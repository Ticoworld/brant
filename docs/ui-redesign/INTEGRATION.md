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

**TP03 browser settlement remains partial.** On the isolated production fixture at port 3177, both disposable browser wallets connected, joined one frozen review and independently approved it. The coordinator kept submission disabled after the first approval. The signed attempt was rejected during VM estimation because the custody lock requires ascending derived owner keys and the browsers had joined in reverse order. The route now constructs transactions in custody-key order and associates each signature with its reviewed input index. The corrected production fixture built successfully. A separately reconstructed and freshly signed canonical-order review passed isolated VM estimation at 4,204,060 cycles. Browser settlement, balance reconciliation and restart recovery remain open. A separate isolated API check verified expiry using a test deadline on a fresh session. Local evidence is under `%LOCALAPPDATA%/Brant-TP03/integrated-qualification`.
