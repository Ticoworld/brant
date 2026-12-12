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
