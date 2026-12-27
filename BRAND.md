# RescueAI brand and design system

**Give missed deliveries a second chance.**

RescueAI is Dellivery's failed-delivery recovery product. This file is the working reference for the logo, colour, type, tokens and component conventions. The tokens live in code at `frontend/src/styles/tokens.css`; change them there and every screen follows.

## Identity

- **Personality:** intelligent, dependable, efficient, human, operationally precise, premium.
- **Voice:** lead with the next action. Plain words. No hype.
- **Honest status language:** say *Reattempt requested* until the carrier confirms delivery. Say *Payment requested*, not *paid*, until it is received. Never promise refunds, discounts or free delivery.
- **Colour is never the only signal.** Every status colour is paired with text.

## Logo

| Asset | Use |
|---|---|
| `public/rescue/logo.svg` | Primary logo on light grounds (for documents and external use) |
| `public/rescue/reverse.svg` | On charcoal or dark grounds |
| `public/rescue/mark.svg`, `public/favicon.svg` | Mark alone. Use below 120px logo width |
| `src/components/Logo.jsx` | The in-app mark plus wordmark, set in the product typeface |

The turn of the R signals another delivery attempt. Keep clear space of at least a quarter of the mark's width. Do not recolour, rotate, outline or place on busy imagery. The parcel artwork (`public/rescue/parcel.webp`) belongs on introductory surfaces only (landing, sign-in). It has its own cream ground, so blend it with `mix-blend-mode: multiply` and an edge fade.

## Colour

| Token | Value | Use |
|---|---|---|
| `--orange` | `#FA5021` | Delivery Orange. The mark, route cues, focus ring, live pulse. **Not** for text or button fills (white on it is 3.3:1) |
| `--orange-deep` | `#DF4013` | Italic accent phrase, large type only |
| `--orange-ink` | `#B83210` | Orange text at small sizes (AA) |
| `--paper` | `#F8F7F2` | Warm Ivory. Page background |
| `--ink` | `#20211F` | Charcoal. Text, primary buttons |
| `--ink-2` | `#575954` | Secondary text |
| `--ink-3` | `#6B6D66` | Hints and placeholders (4.9:1 on white) |
| `--surface` | `#FFFFFF` | Cards, inputs |
| `--line` / `--line-strong` | `#E2E0D7` / `#CFCDC3` | Hairlines |
| `--good` / `--warn` / `--bad` / `--info` | `#24633F` / `#7F5300` / `#A8261C` / `#3B4452` | Semantic text colours, each with a `-bg` and `-line` pair |

The route cue is a striped orange line (`repeating-linear-gradient`). It marks section labels and the path between steps in the workflow and the resolution tracker.

## Typography

- **Geist Variable** for the interface and headlines. Bold, tight tracking (`-0.055em` at display sizes).
- **Instrument Serif Italic** only for the short accent phrase ("second chance."), always in `--orange-deep`.
- **Monospace** only for small operational labels, AWBs and code.
- **Noto Sans Devanagari and Tamil** are bundled for Hindi and Tamil. Elements carrying those scripts get `lang="hi"` or `lang="ta"` so the browser picks the right font and a 1.7 line height.
- All fonts are self-hosted through `@fontsource` packages. There are no third-party font requests.

Scale: 11, 12, 13, 14 (base), 15, 17, 21, 28, 36px, plus fluid display sizes on the landing page.

## Tokens

Spacing is a 4px scale (`--s-1` to `--s-20`). Radii are restrained: 4, 6, 8, 12, 16px (`--r-xs` to `--r-xl`), pill for chips only. Elevation has three levels (`--sh-1`, `--sh-2`, `--sh-3`); cards use a hairline border plus `--sh-1`. Motion uses `--ease: cubic-bezier(0.2, 0.7, 0.2, 1)` with 120, 200 and 360ms durations, and is switched off by `prefers-reduced-motion`.

Breakpoints: 480, 768, 1024, 1280, 1536px. The console sidebar becomes a drawer below 1024px. The inbox is two panes from 768px and one pane on phones.

## Components

Defined in `src/styles/components.css`, used everywhere:

- **Buttons:** `.btn` (secondary), `.primary` (charcoal), `.ghost`, `.warn`, `.good`, `.bad`; sizes `.sm`, `.big`. Minimum 36px high (30px small); the customer chat uses 48px touch targets.
- **Badges and chips:** `.badge.tone-*` carry a dot and text. `.chip` is neutral metadata.
- **Cards:** white surface, 12px radius. Prefer hairline-separated lists over many boxes.
- **Forms:** 38px inputs, orange focus ring, `.field` for label and help text, `.switch` for on/off settings.
- **Tables:** uppercase 12px headers, 12px row padding. Below 768px a table with `.responsive` becomes labelled cards via `data-label`.
- **States:** `.skeleton` for loading, `.empty` for nothing-here, `.error-note` for failures with a retry. Every data screen shows all three.
- **Dialogs and toasts:** `Confirm` renders through a portal. Toasts are charcoal, bottom right.
- **Focus:** a 2px orange outline with 2px offset on every interactive element, plus a skip link.

Charts are small hand-built SVG or CSS bars (`Overview.jsx`, `Quality.jsx`), coloured from the tokens. No charting library.

## Asset locations

| What | Where |
|---|---|
| Logo, mark, parcel, app icons, Open Graph image | `frontend/public/rescue/` |
| Favicons and Apple touch icon | `frontend/public/favicon.svg`, `favicon.ico`, `apple-touch-icon.png` |
| Web manifest | `frontend/public/manifest.webmanifest` |
| Browser metadata and social tags | `frontend/index.html` (`VITE_SITE_URL` sets the absolute URL) |
| Tokens, base, components | `frontend/src/styles/` |
| Icons | `frontend/src/lib/icons.js` (generated: `node scripts/genIcons.mjs`) |
| Landing sample conversations | `frontend/src/landing/samples.json` (generated from the real engine: `node backend/scripts/genSamples.js`) |

Icons come from Lucide, drawn as outline strokes. No emoji anywhere in the interface.
