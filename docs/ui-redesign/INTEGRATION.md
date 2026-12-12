# WO-INTEGRATION-01

The integration branch combines engineering checkpoint `fe8b594` and design checkpoint `0334894`. The merged trade screen retains `TradeProgress` for direct trades and `BatchBuyPanel` for enabled shared markets.

## Batch view

The batch API returns a typed `batch` object alongside the existing review and session fields. Participant indexes are zero-based and identify positions in the batch. `approved` means the coordinator currently holds a verified witness. `ownLeg` appears when a review has been prepared. Its average price is an exact fraction in shannons per raw token unit. The frontend can apply the market's token denomination for display. `expiresAt` is an ISO 8601 UTC timestamp. `ready-to-submit` means every participant has approved. `settlementTxHash` appears once submission starts, and `confirmed` requires canonical verification.

### Cancellation and expiry

- `coordinator-only` means a participant can cancel an open batch. Expiry and successful cancellation close the coordinator review and clear its stored witnesses. A wallet can sign before the coordinator receives the signature.
- `closed` means the coordinator no longer accepts cancellation. Submission can already be in progress, and a terminal state can also close the review.
- The deadline and cancellation apply to Brant coordination. Existing signatures retain their validity under CKB rules. A party that already holds or can assemble all required signatures for the exact transaction can still submit it while its inputs remain spendable. Settlement requires all participant witnesses. Changes to the reviewed transaction require fresh approvals.

## Local configuration

The production preview runs at `http://127.0.0.1:3168`. The standard production build keeps the design lab and batch feature disabled by default.

The isolated preview binds to `127.0.0.1:3167`. The launch funding-reservations route requires `BRANT_LAUNCH_PROOF_ORIGIN=http://127.0.0.1:3167`, the existing absolute local SQLite path, and the isolated chain configuration. Use the exact host and port in the browser. Both disposable wallets received HTTP 200 from funding reservations, and the request with a different origin returned HTTP 403. Batch creation, joining and cancellation returned the expected typed participant state on the retained isolated chain.

## Integration checks

**VERIFIED:** The Webpack production build and its TypeScript check passed. The production preview served Markets, Portfolio, Activity and Launch. The design lab returned HTTP 404 with its flag off. The token contrast audit, Pudge proof security regression and WO13 browser regression passed. The browser evidence is in `labs/wo13-trade-experience/market-journey/browser-1797050303362/result.json`. The isolated API check covered funding and batch coordination through cancellation.

**VERIFIED (TP03-B integrated browser):** The custody lock rejected a review formed in reverse derived-key order. The route now orders reviews by canonical custody key and assigns each signature to its reviewed input. After rebuilding, two independent disposable browser wallets confirmed the same batch at height 1062. The first history request returned HTTP 503 and a subsequent request returned both fills. A second run recovered the first approval after both browsers reloaded, accepted the second approval, and passed the complete settlement, history and fee assertions at height 1066. The fills were one token each at 24 and 25 CKB, with 0.005 CKB in fees per wallet. Independent CLI replay returned 11 and 4 tokens for the two wallets and 16 total in custody.

The second run measured about 4.35 s for browser display, 4.40 s to make both reviews available, 3.29 s and 2.97 s from approval clicks to recorded approvals, 1.65 s for submission, 1.11 s for isolated settlement and 2.16 s for browser confirmation after mining. Cancellation and expiry were also verified through the isolated API. Full backend restart with a pending browser approval, larger browser cohorts and repeated cold production timings remain open. Local evidence is under `%LOCALAPPDATA%/Brant-TP03/integrated-qualification`.

## TP03 closure qualification

- **VERIFIED:** Three independent browsers retained the exact frozen review across a backend process restart after the first approval. The first approval recovered from SQLite after reload. All three wallets confirmed one canonical batch at height 1070. The browser recovered from an injected history HTTP 503 and returned all three fills. The server also logged contention when separate clients requested the same committed transaction.
- **VERIFIED:** The recovery endpoint now shares one in-flight verification per market and committed transaction. The rebuilt production fixture settled five independent browser approvals in one transaction at height 1078. The suite verified each fill, fee share and wallet debit. The browser recovered from an injected HTTP 503. Server logs showed one direct successor verification and one later verified-state read, with no recovery concurrency rejection in this run. Browser display took 1.40–1.68 s, review availability 3.96 s, approvals 0.45–1.05 s each, submission 0.89 s, isolated settlement 1.03 s and browser confirmation 1.44 s.
- **VERIFIED:** Five isolated production process starts measured the first market display and unsigned Buy proof. The empty checkpoint start took 27.90 s for display and 3.83 s for the proof. Four subsequent cold processes reused the authenticated disk checkpoint. Display took 0.66–1.50 s and proof preparation 0.44–1.00 s. Across all five runs, display was 0.91 s p50 and 27.90 s p95. Proof preparation was 0.77 s p50 and 3.83 s p95. Process startup and the proof-only timing are recorded separately in the raw samples.

The requested engineering qualification passed on the integration branch for the measured isolated cohorts. Browser cohorts above five remain unqualified. Claude's visual refinements were still in an uncommitted worktree at qualification time. The combined release remains pending a published design checkpoint and a final integration check.

Raw samples are included in [TP03 qualification evidence](tp03-evidence/).
