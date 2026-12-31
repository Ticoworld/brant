# P1.4 external acceptance incident: Ulegend

**Open.** Ulegend used UTXO Global against the hosted Pudge preview. Reported symptoms include a wallet eligibility error after signing, unclear submission, stale progress, funding refresh failures, no rejection feedback, and market loading and search friction.

## Verified settlement

Checked the tester's public lock with the Pudge indexer, then verified each transaction's block against the canonical block hash and calculated fees from predecessor capacities and outputs. The hosted reservation endpoint returned HTTP 200 with no current reservation points for the lock. That does not establish the historical state of reservations. Railway deployment 8ad5379f-8b82-4943-8ae8-ae55fe255df4 logged direct custody successor incorporation for the first Buy. The original browser submission journal and rejection callback were not supplied.

| Pudge block | Market action | Net wallet CKB |
| --- | --- | --- |
| 23566644 | Buy 2 JQT | −44.01 |
| 23566669 | Sell 2 JQT | +43.99 |
| 23566683 | Buy 90 JQT | −9900.01 |
| 23566695 | Sell 22 JQT | +3915.99 |
| 23566707 | Buy 1 on a separate market | −22.01 |
| 23566820 | Sell 68 JQT | +5983.99 |

Each trade paid 0.01 CKB. The JQT trades netted zero JQT and the most recent plain change was 9977.94 CKB. No independent JQT withdrawal or rejection callback was established by this history. [Buy receipt](https://pudge.explorer.nervos.org/transaction/0xf467f58cbe73716a0b4f9c01666d6e36fb3db4b8eca561b748146f3cbad25ec1) · [Sell receipt](https://pudge.explorer.nervos.org/transaction/0x36e1446862bfac31ada5d92c6bf07082b6f384fbe7ce7fb2d1485647dea44e75)

## Recovery and acceptance

Use the saved transaction hash to check Pudge status. Keep the funding journal while the result is unknown. A timeout or missing receipt does not authorize a fresh order. A browser with no local journal can use the canonical receipts above to reconcile this incident.

Requalify with the same hosted wallet profile in a fresh session. Reject a Buy and verify no submission for that review. Buy two JQT at the new quote, Sell one, reload, and withdraw the remaining JQT through Portfolio. Record the hashes and canonical blocks and reconcile custody, the withdrawn xUDT, wallet change and all fees. An independent user must carry out wallet approvals. No contract changes are part of this incident.
