// Color parsing, conversion and WCAG 2.x contrast.
// Colors are gamma-encoded sRGB with straight alpha. Channels may sit outside
// 0..1 until `clip` so that out-of-gamut oklch values survive color-mix.

export type Color = { r: number; g: number; b: number; alpha: number };
type Lab = [number, number, number];

const NAMED: Record<string, string> = { transparent: "#0000", white: "#fff", black: "#000" };

const toLinear = (c: number) =>
  Math.sign(c) * (Math.abs(c) <= 0.04045 ? Math.abs(c) / 12.92 : ((Math.abs(c) + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) =>
  Math.sign(c) * (Math.abs(c) <= 0.0031308 ? 12.92 * Math.abs(c) : 1.055 * Math.abs(c) ** (1 / 2.4) - 0.055);

// OKLab <-> linear sRGB, matrices from https://bottosson.github.io/posts/oklab/
export function oklabToColor([L, a, b]: Lab, alpha = 1): Color {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: toGamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: toGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: toGamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    alpha,
  };
}

export function colorToOklab(c: Color): Lab {
  const [r, g, b] = [toLinear(c.r), toLinear(c.g), toLinear(c.b)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

// "50%" -> 0.5 with scale=1, "50%" -> 50 with scale=100; bare numbers pass through.
function num(token: string, percentScale = 1): number {
  if (token === "none") return 0;
  const n = parseFloat(token);
  if (Number.isNaN(n)) throw new Error(`Not a number: ${token}`);
  return token.endsWith("%") ? (n / 100) * percentScale : n;
}

// Split "a b c / d" into channels and alpha.
function channels(body: string): { parts: string[]; alpha: number } {
  const [main, alpha] = body.replace(/,/g, " ").split("/");
  return { parts: main.trim().split(/\s+/), alpha: alpha ? num(alpha.trim()) : 1 };
}

export function parseColor(input: string): Color {
  const s = input.trim().toLowerCase();
  if (s.startsWith("#") || s in NAMED) return parseHex(NAMED[s] ?? s);
  const fn = /^([a-z-]+)\((.*)\)$/s.exec(s);
  if (!fn) throw new Error(`Unsupported color: ${input}`);
  const [, name, body] = fn;
  if (name === "color-mix") return parseColorMix(body);
  const { parts, alpha } = channels(body);
  if (name === "rgb" || name === "rgba") {
    const [r, g, b] = parts.map((p) => num(p, 255) / 255);
    return { r, g, b, alpha: parts.length === 4 ? num(parts[3]) : alpha };
  }
  if (name === "oklch") {
    const [L, C, H] = [num(parts[0]), num(parts[1], 0.4), num(parts[2])];
    const h = (H * Math.PI) / 180;
    return oklabToColor([L, C * Math.cos(h), C * Math.sin(h)], alpha);
  }
  throw new Error(`Unsupported color function: ${name}()`);
}

function parseHex(s: string): Color {
  let hex = s.slice(1);
  if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}([0-9a-f]{2})?$/.test(hex)) throw new Error(`Bad hex color: ${s}`);
  const byte = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  return { r: byte(0), g: byte(2), b: byte(4), alpha: hex.length === 8 ? byte(6) : 1 };
}

/** Split on commas that are not nested inside parentheses. */
export function splitTopLevel(body: string): string[] {
  const out: string[] = [];
  let [depth, start] = [0, 0];
  for (let i = 0; i < body.length; i++) {
    depth += body[i] === "(" ? 1 : body[i] === ")" ? -1 : 0;
    if (body[i] === "," && depth === 0) {
      out.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  return [...out, body.slice(start).trim()];
}

// color-mix() per CSS Color 5 in srgb, oklab or oklch: premultiplied
// interpolation, percentages normalised, shorter hue arc, achromatic hue treated as missing.
function parseColorMix(body: string): Color {
  const [space, ...args] = splitTopLevel(body);
  const items = args.map((arg) => {
    const m = /^(.*?)\s+(-?[\d.]+%)$/s.exec(arg) ?? /^(-?[\d.]+%)\s+(.*)$/s.exec(arg);
    if (!m) return { color: parseColor(arg), p: undefined as number | undefined };
    const [c, p] = m[1].endsWith("%") ? [m[2], m[1]] : [m[1], m[2]];
    return { color: parseColor(c), p: num(p) };
  });
  if (items.length !== 2) throw new Error(`color-mix needs two colors: ${body}`);
  const [p1, p2] = items.map((i) => i.p);
  const w1 = p1 ?? (p2 === undefined ? 0.5 : 1 - p2);
  const w2 = p2 ?? 1 - w1;
  const t = w2 / (w1 + w2);
  const [a, b] = items.map((i) => i.color);
  const alpha = a.alpha * (1 - t) + b.alpha * t;
  const premix = (x: number, y: number) => (alpha ? (x * a.alpha * (1 - t) + y * b.alpha * t) / alpha : 0);
  const outAlpha = alpha * Math.min(1, w1 + w2);

  const inSpace = space.replace(/^in\s+/, "").trim();
  if (inSpace === "srgb") return { r: premix(a.r, b.r), g: premix(a.g, b.g), b: premix(a.b, b.b), alpha: outAlpha };
  const [la, lb] = [colorToOklab(a), colorToOklab(b)];
  if (inSpace === "oklab") return oklabToColor([0, 1, 2].map((i) => premix(la[i], lb[i])) as Lab, outAlpha);
  if (inSpace !== "oklch") throw new Error(`color-mix space not supported: ${inSpace}`);
  const [ca, cb] = [Math.hypot(la[1], la[2]), Math.hypot(lb[1], lb[2])];
  let [ha, hb] = [Math.atan2(la[2], la[1]), Math.atan2(lb[2], lb[1])];
  if (ca < 1e-4) ha = hb;
  if (cb < 1e-4) hb = ha;
  const dh = Math.atan2(Math.sin(hb - ha), Math.cos(hb - ha)); // shorter arc
  const [L, C, H] = [premix(la[0], lb[0]), premix(ca, cb), ha + dh * t];
  return oklabToColor([L, C * Math.cos(H), C * Math.sin(H)], outAlpha);
}

/** Clip to the sRGB gamut (per channel) and round to 8 bits, as a browser paints it. */
export function clip(c: Color): Color {
  const q = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255) / 255;
  return { r: q(c.r), g: q(c.g), b: q(c.b), alpha: Math.min(1, Math.max(0, c.alpha)) };
}

/** Paint `top` over an opaque `bottom` (source-over, in gamma-encoded sRGB). */
export function composite(top: Color, bottom: Color): Color {
  const t = clip(top);
  const b = clip(bottom);
  const mix = (x: number, y: number) => x * t.alpha + y * (1 - t.alpha);
  return clip({ r: mix(t.r, b.r), g: mix(t.g, b.g), b: mix(t.b, b.b), alpha: 1 });
}

export function toHex(c: Color): string {
  const { r, g, b, alpha } = clip(c);
  const byte = (v: number) => Math.round(v * 255).toString(16).padStart(2, "0");
  return `#${byte(r)}${byte(g)}${byte(b)}${alpha < 1 ? byte(alpha) : ""}`;
}

/** WCAG 2.x relative luminance of an opaque color. */
export function luminance(c: Color): number {
  const { r, g, b } = clip(c);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/** WCAG 2.x contrast ratio. Translucent text is composited over the (opaque) background first. */
export function contrast(fg: Color, bg: Color): number {
  const [l1, l2] = [luminance(composite(fg, bg)), luminance(bg)];
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
