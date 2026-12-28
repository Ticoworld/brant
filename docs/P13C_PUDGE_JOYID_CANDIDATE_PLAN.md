# Pudge JoyID candidate publication and acceptance

Local candidate implementation and verification are authorized. Public publication, initialization and each spend require separate review and approval. The existing RVK registration, positions, code cells and independent exit remain on their original profile.

## Reviewed candidate

The separate build uses `BRANT_WALLET_V1=1 BRANT_PUDGE_JOYID_CANDIDATE=1` and the retained P1.3-B source archives and compiler wrapper. The output is in WSL at `~/.local/share/brant-p13c-chains/joyid-pudge-candidate-puFgb3`. Its JoyID authorization checks the public Type IDs and exact executable bytes. The default profile retains its original pins. [Candidate code hashes](../apps/trade-testnet/lib/v2-engine/pudge-joyid-candidate-codes.ts)

| Publication output | File | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| 0 | `market_smt` | 36,648 | `30e8d60f6a2c2aadc3758a1afbb3b1c9fc8bec2176d1b432e69ef6e1f391dfbd` |
| 1 | `marker_candidate` | 13,768 | `dab0591b481817ecb56df993ca3f43d416618488bfafe59ce7238fb96b5d3c44` |
| 2 | `custody_smt` | 46,824 | `7e03b32c5073a78226331dd1f86cd9448304c1b18f935a2f5b50cda6d9f9d583` |
| 3 | `custody_marker` | 20,456 | `11ce8e488b48943a14c5259c5c7f89c5360b2f6d5fbc85d4e5037d40575922df` |
| 4 | `atomic_initializer` | 42,304 | `124c91b194445b7f2585fa84ebd9d59785708f7f69fe2b513555955c16943418` |

The read-only public replay checked Pudge genesis `0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606` and resolved all five pinned JoyID Type IDs to live outputs in canonical history. The retained report is `%LOCALAPPDATA%\Brant-P13C\pudge-joyid-candidate-live-1798427138578.json`. The existing xUDT cell `0xbf6fb538763efec2a70a6a3dcb7242787087e1030c4e7d86585bc63a9d337f5f:0` was live, canonical and matched the candidate xUDT byte hash. Recheck all six cells at public review time. [JoyID Type IDs and executable hashes](../apps/trade-testnet/lib/v2-engine/pudge-joyid-candidate.ts)

## Local verification

- The exact publication build completed isolated standard-secp initialization, Buy, Sell and withdrawal. Public identity is checked separately by the C policy tests with the canonical Type ID and current executable pairs. The public build rejected the archived primary bytes. [Exact-build native evidence](../labs/trade-v2-token/gate2/evidence/native-1798426864453/atomic-market-qualification.json)
- The isolated JoyID snapshot used the same JoyID executable bytes with fresh local Type IDs. The installed CCC signer opened its raw-transaction request in an offline popup fixture and selected the correct JoyID witness index for each operation. The fixture exercised wallet rejection, altered proof and dependency responses, Buy, Sell, restart reconciliation and backend-off withdrawal with a software P-256 key. The malformed responses did not reach submission. [JoyID native receipts](../labs/trade-v2-token/gate2/evidence/native-1798427744003/isolated-joyid-native.json)
- The unsigned public planner is opt-in and requires exact candidate pins. The existing planner rejects the new build in its default profile. The public planner rejects a changed live dependency at review. No public transaction has been prepared from a live funding input, signed or submitted.

## Publication and acceptance sequence

1. **Review publication.** Pick an approved disposable standard-secp Pudge funding account. Read its live eligible cells and assemble one unsigned publication with the five code outputs in the order above and change to that account. At a standard 61 CKB lock footprint the code outputs require 160,305 CKB in occupied capacity, before change and fees. Pin each binary by both checksums and show the owner the inputs, output capacities, fee, change and transaction hash. The funding account, outpoints and exact fee are pending, so this plan is separate from the eventual transaction approval.
2. **Approve and reconcile publication.** Request approval for that exact publication. After commitment, verify the canonical block and the code output data before recording the fresh outpoints. The existing xUDT and five JoyID dependencies require read-only rechecks. The five code cells are new and no legacy inputs or outputs are used.
3. **Review a new market initialization.** Use the opt-in candidate planner with the verified public genesis, published outpoints, canonical xUDT and standard-secp dependency. Proposed fixture terms are supply 1,234 whole tokens, base 3 CKB, step 2 CKB and creator purchase of 7 tokens for 63 CKB. Use a distinct market identity, with its own metadata confirmed for review. Reconcile the market, inventory, reserve, custody root and creator position after separate approval and canonical commitment.
4. **Admit only the new canonical market.** Wire the confirmed profile, receipt, explicit creator scope and recovery review into a separate local Pudge acceptance route. Keep the existing RVK registry and exit path in place. Verify Railway auto-deploy before any push. Public app registration and deployment retain their separate gates.
5. **Run real JoyID acceptance.** Reuse the disposable JoyID Testnet main key after verifying the exact public lock and spendable Pudge balance. Use CCC's raw-transaction approval with the actual public owner lock and pre-resolved pinned dependencies. Test one rejection and verify no submission. Present and approve Buy and Sell separately, checking the raw hash, all untouched witnesses and canonical settlement before advancing. Reload and recover history and balances. Retain a small position for a separately reviewed withdrawal assembled from canonical data and signed with the Brant backend stopped. Store the exact wallet, amounts, witness-group index, canonical receipts and final balances. A hosted popup error or any transaction or dependency drift stops the stage.
