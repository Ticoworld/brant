# Batch buy interface

Branch `ui/brant-integrated` (UI redesign merged with main at `fe8b594`). Status words follow AGENTS.md.

## What changed
- `app/trader/BatchView.tsx` + `batch.css`: presentation only. No request, verification or signing logic.
- `app/trader/BatchBuyPanel.tsx`: its state, API calls, `checkReview`, funding reservations and wallet signing are **unchanged**. Only the returned JSX now renders `<BatchView/>`.
- The panel stays hidden unless `BRANT_BATCH_TRADING=1` and an absolute `BRANT_LAUNCH_SQLITE_PATH` are set, the wallet is ready and the market is the shared Pudge market format. It is not a public feature.
- English accessible names that Codex's `tp03-batch-browser.mjs` addresses are unchanged: heading "Batch buy", labels "Batch quantity", "Maximum purchase price in CKB", "Batch code", "Batch invite code", "Batch transaction hash", buttons "Create batch", "Join batch", "Prepare batch review", "Approve batch", "Submit batch", "Cancel batch", and the text "Your approval is recorded. Waiting for the other wallets." and "Submitted. Waiting for canonical confirmation.". The old "Start another batch" button is now "New batch".

## Guarantees the copy relies on (read from `app/api/v2/batch/route.ts` at `fe8b594`)
| Claim in the UI | Status | Source |
|---|---|---|
| Nothing settles unless every participant approved | VERIFIED in code | `submit` refuses unless every member has a witness |
| Cancelling clears all approvals | VERIFIED in code | `cancel` (status forming/review) deletes every stored witness |
| A submitted batch cannot be cancelled | VERIFIED in code | `cancel` only acts in forming/review; the UI hides Cancel after submit |
| Expired batch: approvals discarded, nothing submitted | VERIFIED in code | expiry sets `expired` and deletes witnesses; the client also refuses to sign after `expires` |
| Only the creator prepares and submits | VERIFIED in code | `freeze`/`submit` require the first member |
| Terms shown are what the wallet signs | VERIFIED in code | the client rebuilds the transaction from live cells and compares terms before signing |
| Your CKB is not spent until the transaction confirms | DERIVED | funding Cells are only spent by the batch transaction; if it never confirms they are not spent |
| Rejected by the chain means nothing was spent | DERIVED | a rejected transaction does not change chain state |
| Review window 5 min to form, 2 min to approve | VERIFIED in code | `expires` values in the route (shown as an absolute time and a live countdown) |
| Reorg after "confirmed" returns to "Checking with the chain" | VERIFIED in code | the status poll moves `confirmed` back to `submitting` if the block no longer matches |

**Not guaranteed, deliberately not claimed:** that a signature you made can never be used once the batch service retains it before cancel or expiry. The route deletes stored witnesses, but a participant has no way to prove deletion. The approval is bound to the exact reviewed transaction (and your max price), which is the actual protection; the UI says only what the code does. **[CONFIRM WITH CODEX]** whether to add a participant-visible statement about replay of an already-signed witness.

## States covered (all inspected in dark, light, en, zh-CN)
Setup, restoring, forming (creator, with one participant and ready), forming (joiner), review (creator and joiner), approval pending in wallet, wallet declined, approved and waiting, all approved (creator can submit), submitting, submitted, confirmed, cancelled, expired, rejected, market changed, service error.

## How it was exercised
`/design-lab/batch` (404 unless `NEXT_PUBLIC_BRANT_DESIGN_LAB=1`) drives the real `BatchView` with a simulated service and simulated other wallets. `node tests/batch-fixture.mjs` runs 21 scenarios: creator journey, joiner journey and failure states in 7 configurations (1440/390 dark and light, English; 390/1440 Chinese). Each state is scanned with axe (WCAG 2.0 to 2.2 A/AA), checked for horizontal overflow and for controls under 32 px, and screenshotted.

**This does not exercise `BatchBuyPanel`'s verification or signing.** No isolated CKB node binary exists on this machine (`labs/trade-v2-token/tools/ckb` is absent), so Codex's retained-chain harness could not be run here. Running `BRANT_BATCH_TRADING=1` through `tests/tp03-batch-browser.mjs` against the isolated node is the remaining proof before any owner-operated public test.
