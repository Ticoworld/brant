# UI redesign qualification record

Date 2026-12-12. Branch `ui/brant-redesign` from `e66fcc4`. Evidence status words follow AGENTS.md.

## VERIFIED (run in this environment)
- `npx tsc --noEmit`: clean.
- `npx next build --webpack`: compiled successfully; `/design-lab` returns 404 on a production start without `NEXT_PUBLIC_BRANT_DESIGN_LAB`.
- Existing browser regression `node tests/experience.mjs` (Edge via `CHROMIUM_PATH`, axe-core 4.10.3 hash-pinned via `AXE_PATH`): `WO13_BROWSER_PASS`. It covers axe WCAG scans, 375 px reflow, Markets/Trade navigation, dialog focus, and asserts no `send_transaction`. The untouched baseline `e66fcc4` passes the same test in a separate worktree. The test first caught three regressions of mine (375 px header overflow, 24 px target size on `summary`, a legacy fixture depending on a 16 px body size), all fixed. It also caught a boot-script regex error that threw on every page; fixed (`String.raw`).
- `node apps/trade-testnet/scripts/contrast-check.mjs`: all token pairs pass AA in dark and light (it initially failed `--line-strong` at 1.7:1; raised to meet 3:1).
- axe-core WCAG 2.0/2.1/2.2 A/AA on Markets, Trade, Portfolio, Activity, Launch at 1440 dark, 390 dark, 1440 light: zero violations (disconnected-wallet state with the real captured market response).
- Keyboard: first 12 Tab stops on every screen show a 2 px focus outline; all interactive elements have accessible names; one `h1` and a `main` landmark per page; no horizontal scroll at the tested widths.
- Screenshots: `docs/ui-redesign/screenshots/before` (baseline, 1440 and 390; the Trade "before" frame shows the loading state because live Pudge reads took ~21 s) and `.../after` (360, 390, 768, 1024, 1440, 1920 dark; 1440 and 390 light; `design-lab-1440`).

## NOT verified / limitations
- Connected-wallet journeys (approval, rejection, uncertain submission, confirmation) were **not exercised** live: no wallet was connected and nothing was signed or broadcast. Their look is specified in `/design-lab` and implemented for the existing states via `TradeProgress` and banners; the underlying logic is untouched and was not re-qualified.
- Chinese rendering uses the existing translations; new strings were given Chinese text, but a full zh-CN visual pass at all widths was not done.
- Light theme was reviewed on Markets, Trade, Launch only.
- `SwapKlinePanel` (classic fallback chart) and legacy fixture/R7/deploy pages keep their old dark styling; legacy pages are pinned to dark.
- Screens were driven with the real API response captured on 2026-12-12 and served through Playwright route stubs; no stub is in app code.
- Broad wallet compatibility, recovery qualification and Phase 1 gates are unchanged by this work.

---

## Integrated pass (branch `ui/brant-integrated`, merged with main `fe8b594`, 2026-12-12)

### VERIFIED
- `tsc --noEmit` clean; `next build --webpack` compiles (with and without the design-lab flag as before).
- `node tests/batch-fixture.mjs` against the production build: `BATCH_FIXTURE_PASS 21/21` (axe zero violations, no overflow, controls at least 32 px, in dark/light, English/Chinese, 1440/390). Run it with `CHROMIUM_PATH`, `AXE_PATH`, `BASE` (default `http://127.0.0.1:3200`) and optionally `SHOTS`.
- The batch fixture found one real defect, fixed: hovering a buy or sell button replaced its fill with the neutral hover colour, failing contrast. `.b-btn--buy/--sell` now keep their fill on hover.
- Light and Chinese reviews with screenshots of all five screens at 1440 and 390 (`screenshots/integrated/pages`: `-light`, `-zh`, `-light-zh` suffixes), plus every batch state (`screenshots/integrated/batch`).
- Removed every native disclosure caret and glyph arrow (`⌄ ↗ ↺ ↻`); disclosures use a square plus/minus, links use the bespoke icon set, trade-type filter is a segmented control.

### NOT verified
- `BatchBuyPanel` against a real chain: no isolated node binary here. See `BATCH_INTERFACE.md`.
- Connected-wallet journeys on the normal Trade ticket remain specified in `/design-lab` and unexercised live.
- Intermittent React error #418 (hydration text mismatch) appears in roughly 1 of 8 loads of every route including `/portfolio`. It is in the shared shell (providers, connector or locale), not the batch panel, and the page recovers by client rendering. Not yet root-caused. The batch test tolerates only this code.
- `node tests/experience.mjs` on this branch: `WO13_BROWSER_PASS`. (It needed one test label update: "Market provenance" is now "Where this data comes from" in `tests/trade-navigation.mjs`; its first cold run timed out compiling the fixture page, the rerun passed.)
