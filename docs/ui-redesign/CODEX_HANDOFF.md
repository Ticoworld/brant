# Handoff to Codex

Branch `ui/brant-redesign` (worktree `C:\Users\timot\Desktop\2026\CKB\trade-ui`, based on `e66fcc4`). Not merged to main. Your working directory was not touched.

## What changed
Presentation only: `app/design/*` (tokens, base CSS, icons, theme, chart theme), `app/trader/{navigation,shell,MarketsScreen,PortfolioScreen,LaunchScreen,PreviewChart,TradePreview}.tsx`, the matching `.css` files, `trade-preview/preview.css`, `globals.css`, `layout.tsx`, `providers.tsx`, a gated `app/design-lab/`, and hex-to-token substitution in remaining files. No change to `lib/`, API routes, wallet/signing, quote/curve math, `use-market-session`, `use-gate2-trade`, or recovery code. Class names used by tests are kept (`brant-wallet`, `preview-editable`, `preview-action`, `preview-segment`, `preview-ticket-details`, `portfolio-*`, `launch-*`).

## Merge notes
- Your uncommitted work touches `TradePreview.tsx` and adds `BatchBuyPanel.tsx`; I edited `TradePreview.tsx` (added `TradeProgress`, wrapped in `trade.busy||trade.pending`). Expect a small textual conflict; take both.
- `LaunchScreen.tsx` constants `field/primary/secondary` now carry `launch-*` classes.
- Hardcoded hex in older screens was replaced by tokens by a mechanical script; `SwapKlinePanel.tsx` (classic fallback chart) and fixture pages were left as-is.

## Needed from you for batch trading UI
Please expose per batch, in one typed object: `participants[]` (count, own index, approved flag each), `ownLeg` exact signed terms (quantity, average price, fee, side), `expiresAt` (absolute UTC), `state` (`collecting | awaiting-own-approval | awaiting-others | expired | settling | confirmed | failed`), `settlementTxHash?`, and an explicit `cancellation` guarantee enum with copy-safe meaning. The design lab prototype (`/design-lab`, Batch section) marks the two statements that need your confirmation: what happens to a signed approval after expiry, and what cancellation really guarantees after signing. Until those exist, no batch UI is exposed publicly.

## Verification environment
`NEXT_PUBLIC_BRANT_DESIGN_LAB=1 npm run dev` serves the lab. QA stubbed `/api/markets` with a captured real response and `/api/v2/launch/availability` with `{enabled:true}` in Playwright only, for rendering; no stub is in app code.

## Integrated branch notes (`ui/brant-integrated`)
- `BatchBuyPanel.tsx` logic is untouched; only its return value changed to `<BatchView/>`. Please keep new batch UI in `BatchView.tsx` props rather than in the panel.
- English accessible names used by `tp03-batch-browser.mjs` are preserved (list in `BATCH_INTERFACE.md`); "Start another batch" is now "New batch".
- Open items for you: [CONFIRM WITH CODEX] replay statement for retained witnesses; run the batch journey on the isolated node with this branch.
- No deploy, no Railway change, no signing or broadcasting was done.

## Checkpoint for final integration (2026-12-12)
- **Branch:** `ui/brant-integrated`, tip is this commit's parent `33ec313` plus this note. It is `ui/brant-redesign` merged with main `fe8b594`. Not merged to main. Your working directory and uncommitted files were not touched; I never edited the checkout at `trade/`.
- **Ownership:** frontend creative direction stays with the UI owner. Please keep presentation in `app/design`, `app/trader/*.css`, `BatchView.tsx` and `PreviewChart.tsx`; send visual or copy changes back rather than restyling in place. Trade and Launch may still get a structural redesign after the combined review.
- **Functional qualification you own:**
  1. Run `BRANT_BATCH_TRADING=1` through `tests/tp03-batch-browser.mjs` on the isolated node with this branch. English accessible names it uses are preserved (see `BATCH_INTERFACE.md`); "Start another batch" is now "New batch".
  2. Answer the one open copy question: whether to tell participants anything about a signed witness the service holds before cancel or expiry.
  3. Re-run `tests/experience.mjs`; it passes here (`WO13_BROWSER_PASS`) after one label change in `tests/trade-navigation.mjs` ("Market provenance" is now "Where this data comes from").
  4. Connected-wallet journeys on the normal Trade ticket have not been exercised by me.
- **Known, not fixed:** intermittent React error #418 on every route (about 1 in 8 loads), from the shared shell; not root-caused. Details in `QUALIFICATION.md`.
- **Possible merge friction:** your uncommitted edits to `TradePreview.tsx` and `use-gate2-trade.ts`. My changes there are small (progress list, icons, copy, connect prop).
- **Evidence:** `QUALIFICATION.md` (VERIFIED / NOT verified), `BATCH_INTERFACE.md`, `screenshots/integrated/`, `tests/batch-fixture.mjs` (21 scenarios).
- **Safety:** no deploy, no Railway change, no signing or broadcasting. Railway auto-deploy was not checked and is not touched by this branch.
