// Reads Kumo's theme CSS and resolves custom properties for one theme and mode.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { splitTopLevel } from "./color.ts";

export type Mode = "light" | "dark";

/** Read in this order: kumo-binding.css imports the other two first. */
export const FILES = ["theme-kumo.css", "theme-fedramp.css", "kumo-binding.css"];

export interface Declaration {
  name: string;
  value: string;
  /** Selector list of the enclosing rule; ":root" for @theme blocks. */
  selector: string;
  /** Declared in an @theme block. Tailwind emits these on :root in a layer below @layer base. */
  theme: boolean;
}

export type KumoCss = { version: string; dir: string; decls: Declaration[] };

/** Load the three files from the installed @cloudflare/kumo, or from another dist/styles folder. */
export function loadKumoCss(dir?: string, version = "unknown"): KumoCss {
  if (!dir) {
    const pkgPath = createRequire(import.meta.url).resolve("@cloudflare/kumo/package.json");
    ({ version } = JSON.parse(readFileSync(pkgPath, "utf8")));
    dir = join(dirname(pkgPath), "dist", "styles");
  }
  const decls = FILES.flatMap((file) => parseDeclarations(readFileSync(join(dir, file), "utf8")));
  return { version, dir, decls };
}

/** Collect every custom property declaration with the selector it sits under. */
export function parseDeclarations(css: string): Declaration[] {
  const out: Declaration[] = [];
  const stack: string[] = [];
  let buf = "";
  let quote = "";
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (quote || ch === '"' || ch === "'") {
      quote = ch === quote ? "" : quote || ch; // braces inside strings are not blocks
      buf += ch;
    } else if (ch === "{") {
      stack.push(buf.trim());
      buf = "";
    } else if (ch === ";" || ch === "}") {
      const decl = /^(--[\w-]+)\s*:\s*([\s\S]+)$/.exec(buf.trim());
      if (decl) {
        const theme = stack.some((p) => p.startsWith("@theme"));
        const selector = theme ? ":root" : stack.filter((p) => !p.startsWith("@")).join(" ");
        out.push({ name: decl[1], value: decl[2].replace(/\s+/g, " ").trim(), selector, theme });
      }
      buf = "";
      if (ch === "}") stack.pop();
    } else buf += ch;
  }
  return out;
}

// A selector made only of :root, [data-theme="x"], [data-mode="y"] and :not([data-theme]).
const ROOT_LEVEL = /^(?::root|\[data-(?:theme|mode)="[\w-]+"\]|:not\(\[data-theme\]\)|\s)+$/;

/**
 * Does a rule set variables for an element in this theme and mode? Rules on :root
 * reach every theme by inheritance; rules naming another theme or mode do not apply.
 */
export function appliesTo(selectorList: string, theme: string, mode: Mode): boolean {
  return splitTopLevel(selectorList).some((sel) => {
    if (!ROOT_LEVEL.test(sel)) return false;
    const modes = [...sel.matchAll(/data-mode="([\w-]+)"/g)].map((m) => m[1]);
    const themes = [...sel.matchAll(/data-theme="([\w-]+)"/g)].map((m) => m[1]);
    if (modes.some((m) => m !== mode)) return false;
    return sel.startsWith(":root") || themes.length === 0 || themes.includes(theme);
  });
}

/** Declarations that apply in a context, lowest precedence first. */
export function applicable(css: KumoCss, theme: string, mode: Mode): Declaration[] {
  return [
    ...css.decls.filter((d) => d.theme),
    ...css.decls.filter((d) => !d.theme && appliesTo(d.selector, theme, mode)),
  ];
}

export type Override = { name: string; mode?: Mode; value: string };

export function variables(css: KumoCss, theme: string, mode: Mode, overrides: Override[] = []) {
  const vars = new Map<string, string>();
  for (const d of applicable(css, theme, mode)) vars.set(d.name, d.value);
  for (const o of overrides) if (!o.mode || o.mode === mode) vars.set(o.name, o.value);
  return vars;
}

/** "text-kumo-brand" -> "--text-color-kumo-brand", "kumo-base" -> "--color-kumo-base". */
export function propertyOf(token: string): string {
  if (token.startsWith("--")) return token;
  return token.startsWith("text-") ? `--text-color-${token.slice(5)}` : `--color-${token}`;
}

// Bodies of every fn(...) call in value, outermost first, with their spans.
function calls(value: string, fn: string) {
  const out: { start: number; end: number; body: string }[] = [];
  for (let start = value.indexOf(`${fn}(`); start >= 0; start = value.indexOf(`${fn}(`, start + 1)) {
    if (/[\w-]/.test(value[start - 1] ?? "")) continue;
    let [depth, end] = [0, start + fn.length];
    for (; end < value.length; end++) {
      if (value[end] === "(") depth++;
      else if (value[end] === ")" && --depth === 0) break;
    }
    out.push({ start, end, body: value.slice(start + fn.length + 1, end) });
  }
  return out;
}

function replaceCalls(value: string, fn: string, replace: (body: string) => string): string {
  let [out, i] = ["", 0];
  for (const c of calls(value, fn)) {
    if (c.start < i) continue; // nested inside a call already replaced
    out += value.slice(i, c.start) + replace(c.body);
    i = c.end + 1;
  }
  return out + value.slice(i);
}

/** Substitute var() (defined value, else fallback) and pick the light-dark() branch. */
export function substitute(value: string, vars: Map<string, string>, mode: Mode, seen = new Set<string>()): string {
  const withVars = replaceCalls(value, "var", (body) => {
    const [name, ...fallback] = splitTopLevel(body);
    if (vars.has(name) && !seen.has(name)) return substitute(vars.get(name)!, vars, mode, new Set(seen).add(name));
    if (fallback.length) return substitute(fallback.join(", "), vars, mode, seen);
    throw new Error(`${name} is not defined and has no fallback`);
  });
  return replaceCalls(withVars, "light-dark", (body) =>
    substitute(splitTopLevel(body)[mode === "light" ? 0 : 1], vars, mode, seen),
  );
}

/** A var(name, fallback) found in the value of the custom property `usedIn`. */
export type VarUse = { name: string; fallback?: string; usedIn: string };

/** Every var() reference in the declarations that apply to a context. */
export function varUses(decls: Declaration[]): VarUse[] {
  return decls.flatMap((d) =>
    calls(d.value, "var").map(({ body }) => {
      const [name, ...fallback] = splitTopLevel(body);
      return { name, fallback: fallback.length ? fallback.join(", ") : undefined, usedIn: d.name };
    }),
  );
}
