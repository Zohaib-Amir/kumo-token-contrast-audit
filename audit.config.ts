// Which text tokens are checked on which surfaces.
// Names are Kumo's Tailwind utility names: text-kumo-x reads --text-color-kumo-x,
// kumo-x reads --color-kumo-x (as in bg-kumo-x).

export type Rule = {
  /** Token name, "*" for any, or "!name" for any except name. */
  text: string;
  surface: string;
  reason: string;
};

export const themes = ["kumo", "fedramp"];

export const text = [
  "text-kumo-default", "text-kumo-strong", "text-kumo-subtle", "text-kumo-placeholder",
  "text-kumo-inactive", "text-kumo-brand", "text-kumo-link", "text-kumo-info",
  "text-kumo-success", "text-kumo-danger", "text-kumo-warning", "text-kumo-inverse",
];

export const surfaces = [
  "kumo-base", "kumo-control", "kumo-canvas", "kumo-elevated", "kumo-overlay",
  "kumo-tint", "kumo-recessed", "kumo-fill", "kumo-contrast",
];

// Matrix pairs that are printed in parentheses and not counted as failures.
export const excluded: Rule[] = [
  { text: "text-kumo-inverse", surface: "!kumo-contrast", reason: "inverse text belongs on kumo-contrast" },
  { text: "!text-kumo-inverse", surface: "kumo-contrast", reason: "kumo-contrast is the inverted surface; only inverse text goes on it" },
  { text: "text-kumo-inactive", surface: "*", reason: "disabled text; WCAG 1.4.3 exempts inactive UI components" },
  { text: "text-kumo-brand", surface: "kumo-fill", reason: "PR #911 notes nothing uses brand text on fill" },
];

// Pairs outside the matrix: status text on its own tint, and badge text on its badge.
export const extraPairs = [
  { text: "text-kumo-info", surface: "kumo-info-tint" },
  { text: "text-kumo-success", surface: "kumo-success-tint" },
  { text: "text-kumo-warning", surface: "kumo-warning-tint" },
  { text: "text-kumo-danger", surface: "kumo-danger-tint" },
  { text: "text-kumo-badge-neutral-subtle", surface: "kumo-fill" }, // config.ts: "Badge uses bg-kumo-fill"
  { text: "text-kumo-badge-inverted", surface: "kumo-badge-inverted" },
];
