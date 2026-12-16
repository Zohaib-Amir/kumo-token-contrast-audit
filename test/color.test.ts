import { describe, expect, it } from "vitest";
import { composite, contrast, parseColor, toHex } from "../src/color.ts";

const hex = (css: string) => toHex(parseColor(css));
const ratio = (fg: string, bg: string) => contrast(parseColor(fg), parseColor(bg));
const near = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(0.02);

describe("color conversion", () => {
  it("converts achromatic oklch to the expected hex", () => {
    expect(hex("oklch(55.6% 0 0)")).toBe("#737373");
    expect(hex("oklch(98% 0 0)")).toBe("#f8f8f8");
    expect(hex("oklch(96.5% 0 0)")).toBe("#f3f3f3");
  });

  it("converts chromatic oklch, matching hex values quoted in #733 and #911", () => {
    expect(hex("oklch(0.5772 0.2324 260)")).toBe("#056dff");
    expect(hex("oklch(55.5% 0.163 48.998)")).toBe("#bb4d00");
  });

  it("clips out-of-gamut oklch per channel", () => {
    const c = parseColor("oklch(70% 0.35 30)");
    expect(c.r).toBeGreaterThan(1);
    expect(c.g).toBeLessThan(0);
    expect(toHex(c)).toBe("#ff0000");
  });

  it("parses hex, rgb() and alpha", () => {
    expect(parseColor("#fff")).toEqual({ r: 1, g: 1, b: 1, alpha: 1 });
    expect(hex("rgb(0 0 0 / 50%)")).toBe("#00000080");
    expect(hex("rgba(0, 0, 0, 0.5)")).toBe("#00000080");
    expect(parseColor("oklch(14.5% 0 0 / 0.1)").alpha).toBe(0.1);
  });

  it("mixes like color-mix()", () => {
    expect(hex("color-mix(in srgb, #ff0000 50%, #0000ff)")).toBe("#800080");
    expect(hex("color-mix(in oklab, #ff0000 25%, transparent)")).toBe("#ff000040");
    // black has no hue, so mixing in oklch keeps the brand hue and scales L and C
    expect(hex("color-mix(in oklch, oklch(0.5772 0.2324 260), black 10%)")).toBe(hex("oklch(0.51948 0.20916 260)"));
  });

  it("composites a translucent color over an opaque one", () => {
    expect(toHex(composite(parseColor("rgb(0 0 0 / 0.5)"), parseColor("#fff")))).toBe("#808080");
  });
});

describe("WCAG 2.x contrast", () => {
  it("gives 21:1 for black on white, in either order", () => {
    expect(ratio("#000", "#fff")).toBe(21);
    expect(ratio("#fff", "#000")).toBe(21);
    expect(ratio("#737373", "#737373")).toBe(1);
  });

  it("matches the hex pairs published in #733 and #1015", () => {
    near(ratio("#f6821f", "#ffffff"), 2.58); // #733, light base
    near(ratio("#f6821f", "#0f0f0f"), 7.42); // #733, dark base
    near(ratio("#737373", "#f8f8f8"), 4.46); // #1015, subtle on elevated
    near(ratio("#a1a1a1", "#ffffff"), 2.58); // #1015, placeholder on white
  });

  it("composites translucent text over the background first", () => {
    expect(ratio("rgb(0 0 0 / 0.5)", "#fff")).toBeCloseTo(ratio("#808080", "#fff"), 10);
  });
});
