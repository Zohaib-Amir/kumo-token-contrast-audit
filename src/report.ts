// Plain-text report: one matrix per theme and mode, then the fallback drift list.
import * as config from "../audit.config.ts";
import { type Cell, type Drift, type Matrix, fallbackDrift, matrices } from "./audit.ts";
import { type KumoCss, type Mode, type Override, propertyOf } from "./css.ts";

const AA = 4.5;
const COL = 9;
const LABEL = 31;

const counted = (cells: Cell[]) => cells.filter((c) => !c.excluded);
const failing = (cells: Cell[]) => counted(cells).filter((c) => c.ratio < AA);

// Digits stay aligned: the marker column holds "!" for a failure or ")" for an excluded pair.
function cell(c: Cell): string {
  const r = c.ratio.toFixed(2);
  if (c.excluded) return `(${r}`.padStart(COL - 1) + ")";
  return r.padStart(COL - 1) + (c.ratio < AA ? "!" : " ");
}

function matrix(m: Matrix): string[] {
  const first = m.rows[0];
  const lines = [
    `${m.theme} / ${m.mode}`.padEnd(LABEL) + first.map((c) => c.surface.replace(/^kumo-/, "").padStart(COL - 1) + " ").join(""),
    "".padEnd(LABEL) + first.map((c) => c.bg.padStart(COL - 1) + " ").join(""),
    ...m.rows.map((row) => `${row[0].text.padEnd(22)} ${row[0].fg}`.padEnd(LABEL) + row.map(cell).join("")),
    "",
    ...m.extra.map((c) => `  ${`${c.text} on ${c.surface}`.padEnd(52)} ${c.fg} on ${c.bg} ${cell(c)}`),
  ];
  const all = [...m.rows.flat(), ...m.extra];
  lines.push(`  ${failing(all).length} of ${counted(all).length} counted pairs are under ${AA}:1`, "");
  return lines;
}

const describe = (pattern: string, kind: string) =>
  pattern === "*" ? `any ${kind}` : pattern.startsWith("!") ? `any ${kind} but ${pattern.slice(1)}` : pattern;

// "--text-color-kumo-x" -> "text-kumo-x", "--color-kumo-x" -> "kumo-x"
const tokenOf = (property: string) => property.replace(/^--text-color-/, "text-").replace(/^--color-/, "");

function wrap(words: string[], indent: string, width = 100): string[] {
  const lines = [indent];
  for (const w of words) {
    if (lines.at(-1)!.length + w.length > width) lines.push(indent);
    lines[lines.length - 1] += `${w} `;
  }
  return lines.map((l) => l.trimEnd());
}

function drift(list: Drift[]): string[] {
  const pad = "".padEnd(31);
  const where = (f: Drift["fallbacks"][number]) => `${f.value} ${f.hex} in ${f.usedIn.map(tokenOf).join(", ")}`;
  const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const defined = sorted.filter((d) => d.defined);
  // Undefined names outside Kumo's namespace with one consistent fallback are listed compactly.
  const quiet = sorted.filter((d) => !d.defined && d.fallbacks.length === 1 && !d.name.startsWith("--color-kumo-"));
  const loud = sorted.filter((d) => !d.defined && !quiet.includes(d));
  return [
    "Fallback drift: the var() fallback renders differently from the value these files define",
    ...defined.flatMap((d) => [
      `  ${d.name.padEnd(28)} defined  ${d.defined!.value} ${d.defined!.hex}`,
      ...d.fallbacks.map((f) => `${pad}fallback ${where(f)}`),
    ]),
    "",
    "Never defined in these files, so the fallback renders unless something else defines it",
    ...loud.flatMap((d) => [
      `  ${d.name.padEnd(28)} ${d.fallbacks.length > 1 ? "fallbacks disagree:" : ""}`.trimEnd(),
      ...d.fallbacks.map((f) => `${pad}${where(f)}`),
    ]),
    `  ${quiet.length} more, each with one fallback:`,
    ...wrap(quiet.map((d) => d.name), "    "),
  ];
}

/** --set <token>[.light|.dark]=<css color>, repeatable. */
export function parseArgs(argv: string[]): Override[] {
  const overrides: Override[] = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--") continue;
    const spec = argv[i] === "--set" ? argv[++i] : argv[i].startsWith("--set=") ? argv[i].slice(6) : undefined;
    const m = spec ? /^([\w-]+?)(?:\.(light|dark))?=(.+)$/.exec(spec) : null;
    if (!m) throw new Error(`Unexpected argument: ${argv[i]}\nUsage: audit:contrast [--set text-kumo-brand.light=#bb4d00]`);
    overrides.push({ name: propertyOf(m[1]), mode: m[2] as Mode | undefined, value: m[3] });
  }
  return overrides;
}

export function report(css: KumoCss, overrides: Override[] = []): string {
  const ms = matrices(css, overrides);
  const sets = overrides.map((o) => `${o.name}${o.mode ? ` (${o.mode})` : ""} = ${o.value}`);
  return [
    `@cloudflare/kumo ${css.version}: theme-kumo.css, theme-fedramp.css, kumo-binding.css`,
    `WCAG 2.x contrast of text over surface. "!" = under ${AA}:1, "( )" = excluded pair, not counted.`,
    "Translucent surfaces are composited over kumo-base. Variables these files do not define use their fallback.",
    `Overrides: ${sets.length ? sets.join("; ") : "none"}`,
    "",
    ...ms.flatMap(matrix),
    `Total: ${failing(ms.flatMap((m) => [...m.rows.flat(), ...m.extra])).length} counted pairs under ${AA}:1`,
    "",
    "Excluded pairs (audit.config.ts)",
    ...config.excluded.map((r) => `  ${describe(r.text, "text")} on ${describe(r.surface, "surface")}: ${r.reason}`),
    "",
    ...drift(fallbackDrift(css)),
  ]
    .map((line) => line.trimEnd())
    .join("\n");
}
