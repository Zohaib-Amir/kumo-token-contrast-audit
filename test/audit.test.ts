// Runs against the CSS in the installed @cloudflare/kumo package, the same files the CLI reads.
import { describe, expect, it } from "vitest";
import { surfaces } from "../audit.config.ts";
import { fallbackDrift, pair, resolver } from "../src/audit.ts";
import { composite, contrast, toHex } from "../src/color.ts";
import { type Mode, loadKumoCss } from "../src/css.ts";
import { parseArgs, report } from "../src/report.ts";

const css = loadKumoCss();
const ratio = (theme: string, mode: Mode, text: string, surface: string, args: string[] = []) =>
  pair(resolver(css, theme, mode, parseArgs(args)), text, surface).ratio;
const near = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(0.02);

// PR #911's table: brand text in light mode, before and after the change.
const PR_911: Record<string, [number, number]> = {
  "kumo-base": [2.58, 5.03],
  "kumo-control": [2.58, 5.03], // the table's first row is "base / control"
  "kumo-overlay": [2.5, 4.86],
  "kumo-elevated": [2.43, 4.74],
  "kumo-tint": [2.37, 4.61],
  "kumo-recessed": [2.33, 4.53],
  "kumo-fill": [2.05, 3.99],
};

describe("@cloudflare/kumo theme CSS", () => {
  it("is the pinned version", () => {
    expect(css.version).toBe("2.21.0");
  });

  it("reproduces issue #733: text-kumo-brand on kumo-base", () => {
    near(ratio("kumo", "light", "text-kumo-brand", "kumo-base"), 2.58);
    near(ratio("kumo", "dark", "text-kumo-brand", "kumo-base"), 7.42);
  });

  it("reproduces PR #911's before and after columns", () => {
    for (const [surface, [before, after]] of Object.entries(PR_911)) {
      near(ratio("kumo", "light", "text-kumo-brand", surface), before);
      near(ratio("kumo", "light", "text-kumo-brand", surface, ["--set", "text-kumo-brand.light=#bb4d00"]), after);
    }
  });

  it("leaves only fill and the excluded kumo-contrast under 4.5 in the brand row with #bb4d00", () => {
    const r = resolver(css, "kumo", "light", parseArgs(["--set", "text-kumo-brand.light=#bb4d00"]));
    const under = surfaces.map((s) => pair(r, "text-kumo-brand", s)).filter((c) => c.ratio < 4.5);
    expect(under.map((c) => c.surface)).toEqual(["kumo-fill", "kumo-contrast"]);
    near(under[1].ratio, 4.03);
    expect(under[1].excluded).toContain("only inverse text");
  });

  it("gives the same result for PR #911's var(--color-amber-700, ...) value", () => {
    const value = "text-kumo-brand.light=var(--color-amber-700, oklch(55.5% 0.163 48.998))";
    near(ratio("kumo", "light", "text-kumo-brand", "kumo-base", ["--set", value]), 5.03);
  });

  it("keeps dark brand text within PR #911's 5.86-7.85 range", () => {
    const dark = Object.keys(PR_911).map((s) => ratio("kumo", "dark", "text-kumo-brand", s));
    near(Math.min(...dark), 5.86);
    near(Math.max(...dark), 7.85);
  });

  it("reproduces PR #1015's text-kumo-subtle on elevated", () => {
    near(ratio("kumo", "light", "text-kumo-subtle", "kumo-elevated"), 4.46);
  });

  it("resolves recessed through --color-kumo-neutral-125 to #f3f3f3, where #1015 reports #f5f5f5", () => {
    const r = resolver(css, "kumo", "light");
    expect(toHex(r.surface("kumo-recessed"))).toBe("#f3f3f3");
    expect(toHex(r.surface("kumo-tint"))).toBe("#f5f5f5");
    near(ratio("kumo", "light", "text-kumo-subtle", "kumo-recessed"), 4.27);
  });

  it("composites translucent surfaces over kumo-base of the same theme", () => {
    const kumo = resolver(css, "kumo", "light");
    const fedramp = resolver(css, "fedramp", "light");
    expect(kumo.color("kumo-warning-tint").alpha).toBeCloseTo(0.2, 10);
    expect(toHex(kumo.surface("kumo-warning-tint"))).toBe("#fffaea");
    near(ratio("kumo", "light", "text-kumo-warning", "kumo-warning-tint"), 4.0);
    expect(toHex(fedramp.color("kumo-base"))).toBe("#5b697c");
    expect(toHex(fedramp.surface("kumo-warning-tint"))).toBe(
      toHex(composite(fedramp.color("kumo-warning-tint"), fedramp.color("kumo-base"))),
    );
  });

  it("matches #1015's warning-tint pair when the tint sits on kumo-canvas instead", () => {
    const r = resolver(css, "kumo", "light");
    const bg = composite(r.color("kumo-warning-tint"), r.color("kumo-canvas"));
    expect(toHex(bg)).toBe("#fcf7e6");
    near(contrast(r.color("text-kumo-warning"), bg), 3.89);
  });

  it("reports fallbacks that differ from the defined value, and undefined variables", () => {
    const drift = fallbackDrift(css);
    const n125 = drift.find((d) => d.name === "--color-kumo-neutral-125");
    expect(n125?.defined?.value).toBe("oklch(96.5% 0 0)");
    expect(n125?.fallbacks).toEqual([{ value: "oklch(96% 0 0)", hex: "#f2f2f2", usedIn: ["--color-kumo-recessed"] }]);
    const n25 = drift.find((d) => d.name === "--color-kumo-neutral-25");
    expect(n25?.defined).toBeUndefined();
    expect(n25?.fallbacks.map((f) => f.value)).toEqual(["oklch(98.75% 0 0)", "oklch(98.5% 0 0)"]);
    expect(drift.find((d) => d.name === "--color-kumo-neutral-75")).toBeUndefined();
  });

  it("prints four matrices with failing pairs marked", () => {
    const out = report(css);
    for (const heading of ["kumo / light", "kumo / dark", "fedramp / light", "fedramp / dark"]) {
      expect(out).toContain(heading);
    }
    expect(out).toMatch(/text-kumo-brand\s+#f6821f\s+2\.58!/);
    expect(out).toContain("Fallback drift");
  });

  it("rejects arguments it does not understand", () => {
    expect(parseArgs(["--set", "kumo-base=#fff"])).toEqual([{ name: "--color-kumo-base", mode: undefined, value: "#fff" }]);
    expect(() => parseArgs(["--bogus"])).toThrow();
  });
});
