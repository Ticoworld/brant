# Brant design system

Branch `ui/brant-redesign`, app `apps/trade-testnet`. Presentation only; no contract, signing, calculation or recovery logic was changed.

## Identity
Brant is a brant goose: dark, disciplined, flies in formation. The identity is a flat, hairline, instrument-like interface in ink and chalk with one brand colour, **Collar** (ultramarine), and a **formation mark** (`Formation` in `app/design/icons.tsx`, two chevrons) used as an editorial marker. No gradients, no shadows on surfaces, no pill shapes, no floating cards. Radii are 3, 6 and 8 px. Borders are 1 px hairlines. Existing wordmark retained (white on dark, black on light).

## Colour: brand is separate from finance
| Role | Tokens | Rule |
| --- | --- | --- |
| Brand | `--brand`, `--brand-strong`, `--brand-soft`, `--brand-line`, `--on-brand` | Navigation, wallet entry, selection, focus, primary non-trade actions. Never means gain/loss. |
| Buy / gain | `--buy`, `--buy-soft`, `--buy-line`, `--on-buy` | Only buy side, gains, confirmed success. |
| Sell / loss | `--sell`, `--sell-soft`, `--sell-line`, `--on-sell` | Only sell side, losses, errors. |
| Warning | `--warn`, `--warn-soft`, `--warn-line` | Stale data, price impact, uncertain outcomes, recovery caveats. |
| Surface ladder | `--bg --sunken --surface --raised --hover --line --line-strong` | Dark and light values in `app/design/tokens.css`. |
| Text | `--ink --ink-2 --muted --faint` | |

Dark is default; light follows `prefers-color-scheme` and a header toggle (persisted in `localStorage` key `brant-theme`, applied before paint by an inline script). Colour is never the only carrier of meaning: sides are labelled, banners carry icons and titles.
`node apps/trade-testnet/scripts/contrast-check.mjs` verifies the token pairs against WCAG 2.2 AA (4.5:1 text, 3:1 UI boundaries) in both themes. Result: all pass.
Regional convention note: some Chinese-language markets treat red as up. Because direction colours are tokens, a locale-specific swap is a two-line change; it is **not** enabled, to avoid confusion with Sell = red.

## Type
Display and numbers in headings: **Space Grotesk** (variable, OFL, already bundled in `public/fonts`). UI text: **Geist** (bundled). Tabular figures everywhere prices appear. Chinese falls back to Microsoft YaHei / PingFang SC. Scale: 12 / 13 / 14 / 16 / 20 / 28 / 40.

## Space, shape, density
4 px base (`--s1`..`--s7`). Hit target `--hit` = 44 px for primary controls (WCAG 2.2 target size AAA-ish; minimum is 24). Dense tables use 56-76 px rows. Panels are flat bordered surfaces; sections inside a panel use dividers, not nested cards.

## Components (`app/design/base.css`, `.b-*`)
`b-btn` (+ `--brand --buy --sell --quiet --sm`), `b-panel`, `b-banner` (`info ok warn error`, inline only), `b-tabs`, `b-skeleton`, `trade-progress` (Prepare → Approve in wallet → Submit → Confirm on-chain). Icons: bespoke 20 px square-cap SVG set in `app/design/icons.tsx` (no icon dependency). Chart colours come from the same tokens through `app/design/chart-theme.ts` and re-render on theme change.

## Navigation and responsiveness
Top bar at ≥ 901 px: Markets, Trade, Portfolio, Activity, Launch, network chip, wallet, theme, language. Under 901 px a five-item bottom tab bar replaces the text nav; the network chip collapses to a status dot with an accessible name. Liquidity and Community are intentionally **not** in navigation (unimplemented). Pillar structure when they ship: Trade · Liquidity · Launch · Community as primary, Portfolio and Activity as account-level items.
Layout breakpoints: 640, 900/1023, 1180. Tested at 360, 390, 768, 1024, 1440, 1920.

## Screens
- **Markets**: searchable ledger of real markets with only substantiated fields (buy/sell price, spendable curve reserve, inventory, provenance). A one-line note explains curve pricing for newcomers. No volume, TVL or APY is invented.
- **Trade**: identity + buy/sell price strip; confirmed-trade candles and volume (TradingView Lightweight Charts attribution preserved); ticket with Buy/Sell, quantity wells, presets, Max, price impact, fee, funding requirements; execution progress; recent confirmed trades; market details and verification state.
- **Launch**: stepper (Create, Review, Launch), sticky summary (supply, start price, costs), plain-language "How a launch works" (first purchase funds the curve; some CKB is locked as Cell capacity; wallet approval), saved-session recovery untouched.
- **Portfolio**: balances listed by location (wallet capacity, eligible trading funds, CKB held in token Cells/other = derived, wallet RVK, held in Brant, total) with a verification state per row; withdrawal panel carries an explicit caveat that independent withdrawal is qualified only for the registered RVK market.
- **Activity**: unchanged data, restyled ledger with expandable verified details.

## Isolated design lab
`/design-lab` renders tokens, controls, all wallet and transaction states, the batch journey prototype, and Liquidity/Community prototypes. It returns 404 unless `NEXT_PUBLIC_BRANT_DESIGN_LAB=1` at build/dev time, so it is not part of the public product.

## Rules added in the integrated pass
- No native carets or glyph arrows. Disclosures (`details/summary`) get a square plus/minus from `base.css`; links and quiet buttons use icons from `design/icons.tsx`; selects with three or fewer options become segmented controls.
- Copy is short and in plain trader language: no more than one sentence of helper text per control, and no protocol vocabulary (Cell, Merkle, canonical, provenance) unless the user must act on it.
- Coloured buttons keep their fill on hover (`.b-btn--buy/--sell/--brand`).
