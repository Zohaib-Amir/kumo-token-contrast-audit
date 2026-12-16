# kumo-token-contrast-audit

Prints WCAG 2.x contrast ratios for the semantic color tokens of [Kumo](https://github.com/cloudflare/kumo). It reads `theme-kumo.css`, `theme-fedramp.css` and `kumo-binding.css` from the installed `@cloudflare/kumo@2.21.0`, resolves `var()` fallbacks, `light-dark()`, oklch, `color-mix()` and alpha to sRGB, and prints text tokens over surfaces for the kumo and fedramp themes, light and dark. It also lists drifting `var()` fallbacks and undefined variables.

## Run

Needs Node 22.12+ and pnpm. No network after install.

```sh
pnpm i
pnpm audit:contrast
pnpm audit:contrast --set text-kumo-brand.light=#bb4d00
pnpm test
```

## Output

- `text-kumo-brand` on `kumo-base`, light: 2.58:1, as in [#733](https://github.com/cloudflare/kumo/issues/733). The row matches the "before" column of [PR #911](https://github.com/cloudflare/kumo/pull/911). With its `#bb4d00` it matches "after": only fill stays under 4.5, besides the excluded `kumo-contrast` (4.03), which only takes inverse text.
- `text-kumo-subtle` on `kumo-elevated`: 4.46:1, as in [PR #1015](https://github.com/cloudflare/kumo/pull/1015). #1015 reports recessed as #f5f5f5 (4.34). Here recessed's `var(--color-kumo-neutral-125, oklch(96% 0 0))` resolves to `oklch(96.5% 0 0)` from `kumo-binding.css`: #f3f3f3, 4.27:1, which #911's recessed figure also implies.
- Translucent surfaces are composited over `kumo-base`, so #1015's warning-tint pair (#fcf7e6, 3.89: the tint over `kumo-canvas`) reads 4.00 here.
- Pairs and exclusions, each with a reason, live in `audit.config.ts`.

## Rough edges

- WCAG 2.x only, no APCA. Out-of-gamut oklch is clipped per channel, which can differ slightly from browser gamut mapping.
- Variables these files never define, like Tailwind's `--color-neutral-500`, use their inline fallback.
- fedramp sets `kumo-base` and `kumo-canvas` to `#5b697c` in both modes, so most text fails there. I have not checked how that theme is meant to be used.
- It checks token pairs, not rendered pages: a complement to #1015's browser checks, not a replacement. Some flagged pairs never meet.
- Next: run it from the theme generator's tests (`generate-css.test.ts` checks selectors, not contrast).
