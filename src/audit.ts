// Contrast matrices and fallback drift, computed from the resolved tokens.
import * as config from "../audit.config.ts";
import { type Color, composite, contrast, parseColor, toHex } from "./color.ts";
import { type KumoCss, type Mode, type Override, applicable, propertyOf, substitute, variables, varUses } from "./css.ts";

export const MODES: Mode[] = ["light", "dark"];

/** One text/surface pair. `excluded` holds the audit.config.ts reason if it is not counted. */
export type Cell = { text: string; surface: string; fg: string; bg: string; ratio: number; excluded?: string };
export type Matrix = { theme: string; mode: Mode; rows: Cell[][]; extra: Cell[] };

const matches = (pattern: string, token: string) =>
  pattern === "*" || (pattern.startsWith("!") ? pattern.slice(1) !== token : pattern === token);

export function exclusion(text: string, surface: string): string | undefined {
  return config.excluded.find((r) => matches(r.text, text) && matches(r.surface, surface))?.reason;
}

/** Token -> color for one theme and mode. Translucent surfaces are painted over kumo-base. */
export function resolver(css: KumoCss, theme: string, mode: Mode, overrides: Override[] = []) {
  const vars = variables(css, theme, mode, overrides);
  const color = (token: string): Color => {
    const value = vars.get(propertyOf(token));
    if (value === undefined) throw new Error(`${propertyOf(token)} is not defined for ${theme} ${mode}`);
    return parseColor(substitute(value, vars, mode));
  };
  const base = color("kumo-base");
  const surface = (token: string) => {
    const c = color(token);
    return c.alpha < 1 ? composite(c, base) : c;
  };
  return { color, surface };
}

export function pair(r: ReturnType<typeof resolver>, text: string, surface: string): Cell {
  const [fg, bg] = [r.color(text), r.surface(surface)];
  return { text, surface, fg: toHex(fg), bg: toHex(bg), ratio: contrast(fg, bg), excluded: exclusion(text, surface) };
}

export function matrices(css: KumoCss, overrides: Override[] = []): Matrix[] {
  return config.themes.flatMap((theme) =>
    MODES.map((mode) => {
      const r = resolver(css, theme, mode, overrides);
      return {
        theme,
        mode,
        rows: config.text.map((t) => config.surfaces.map((s) => pair(r, t, s))),
        extra: config.extraPairs.map((p) => pair(r, p.text, p.surface)),
      };
    }),
  );
}

export interface Drift {
  name: string;
  /** Value defined in the three files, or undefined if none defines it. */
  defined?: { value: string; hex: string };
  fallbacks: { value: string; hex: string; usedIn: string[] }[];
}

/**
 * var() references whose fallback renders differently from the defined value,
 * plus every referenced variable the three files never define.
 */
export function fallbackDrift(css: KumoCss): Drift[] {
  const out = new Map<string, Drift>();
  for (const theme of config.themes) {
    for (const mode of MODES) {
      const vars = variables(css, theme, mode);
      const hex = (value: string) => {
        const resolved = substitute(value, vars, mode);
        try { return toHex(parseColor(resolved)); } catch { return resolved; } // non-colors compare as text
      };
      for (const use of varUses(applicable(css, theme, mode))) {
        if (use.fallback === undefined) continue;
        const value = vars.get(use.name);
        const defined = value === undefined ? undefined : { value, hex: hex(value) };
        const fallbackHex = hex(use.fallback);
        if (defined?.hex === fallbackHex) continue;
        const drift: Drift = out.get(use.name) ?? { name: use.name, defined, fallbacks: [] };
        out.set(use.name, drift);
        let fb = drift.fallbacks.find((f) => f.value === use.fallback);
        if (!fb) drift.fallbacks.push((fb = { value: use.fallback, hex: fallbackHex, usedIn: [] }));
        if (!fb.usedIn.includes(use.usedIn)) fb.usedIn.push(use.usedIn);
      }
    }
  }
  return [...out.values()];
}
