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

## WO-RELEASE-01 combined production build

- **VERIFIED** The integration contains Claude’s `0f42b4d`, engineering `e6aa51a`, and the scoped TP03 acceptance record at `349c537`. The original TP03 evidence remains applicable within its recorded scope.
- **VERIFIED** Under CPU and network throttling, the original build raised React #418. The hydration trace showed React trying to match `ccc-connector` against `<head>` metadata while the actual connector was already present in `<body>`. Removing the explicit `<head>` from the root layout let Next manage head metadata. The synchronous theme script now runs at the start of the body, before page content. The rebuilt production shell passed `node tests/release-hydration.mjs` on 30 throttled first loads across five routes and retained the saved light theme and Simplified Chinese locale. Both batch harnesses now report hydration errors as failures.
- **VERIFIED** The Webpack production build and TypeScript check passed. Markets, Trade, Portfolio, Activity and Launch rendered at 390 px and 1440 px with zero horizontal overflow and zero automated axe violations under the selected WCAG A/AA rules.
- **VERIFIED** With normal preview flags, `/design-lab` and `/design-lab/batch` returned 404. Batch availability and Launch write availability both returned `enabled: false`, and a batch POST returned 404.
- **VERIFIED** The English and Simplified Chinese batch messages explain that cancellation or expiry clears Brant’s stored approvals and that a fully signed copy can still settle while its inputs remain spendable. The existing coordinator and chain guarantees are recorded in [INTEGRATION.md](INTEGRATION.md).
- **VERIFIED** On the retained isolated CKB chain, two independent browser contexts used separate disposable wallets and the actual review, signing and verification path. One approval left submission disabled. After the second approval, the batch settled canonically at height 1089 in transaction `0xb4a266531697f08b83e799f89655daeec8aff39e2e4a3d90b099ffb952438e42`. Both wallets saw confirmation. Verified history attributed one ABR to each, and the funding inputs and change outputs reconciled at 38 and 39 CKB plus a 0.005 CKB fee share each. The browser recorded zero hydration or uncaught page errors.

**Result:** PASS for combined release qualification on the isolated chain and local production preview. Founder acceptance is pending. Batch trading remains gated in the normal preview. Public wallet compatibility is outside this qualification.

## Founder acceptance and follow-up — 2026-12-12

The founder accepted `1b4c6139cd6cbdce1e0725616c01d74f33d8b138` and requested integration of Claude’s `b7a7ec1`. The follow-up production build and TypeScript check passed. Targeted Chromium checks covered the four affected areas:

- **Trade navigation:** Clicking Trade from Markets opens the only listed market. A delayed catalog with multiple markets leaves the mobile visitor on the chooser. The header also reopens a saved market.
- **Launch availability:** The actual disabled availability endpoint produces a clear explanation, a link to Markets and a wallet action for finding saved launches. The creation form is gated.
- **Market verification wording:** Controlled market responses confirmed that the two UI states read “Trades checked on chain” and “Showing last snapshot.” The provenance disclosure still opens.
- **Activity scope:** With one market, Activity explains why there is no selector. With multiple markets, the selector works. Market trades and personal activity have distinct pressed states, and personal activity prompts for a verified wallet when disconnected.

Market and catalog responses were controlled in the browser to exercise both data states and listing counts. The real feature gates returned 404 for the design lab routes and disabled batch and Launch writes. TP03 is closed with PASS within its demonstrated scope. P1.3 awaits PM review.
