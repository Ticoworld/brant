# Active work order — Phase 1 / P1.4

This work order applies to the hosted P1.4 external trial. The [P2.1 work order](BRANT_P2_1_WORK_ORDER.md) governs engineering on `codex/brant-phase-2`.

The Phase 2 branch has an [isolated P2.2 funded order checkpoint](BRANT_P2_2_CHECKPOINT.md), a [compact order and Maker Vault continuation](BRANT_P2_2_CAPITAL.md), and an [isolated native fee and recovery qualification](BRANT_P2_2_NATIVE.md). The [P2.3 integration work order](BRANT_P2_3_WORK_ORDER.md) is prepared for review. The existing public code and P1.4 preview retain their separate authorization gates.

P1.1 / WO2 and P1.2 / TP03 are closed. The founder accepted combined baseline `1b4c613` on 2026-12-12. See the [milestones](BRANT_MILESTONES.md) and [release evidence](ui-redesign/QUALIFICATION.md).

P1.3 is closed from `e1b7a9f`. For P1.4, run deployment smoke checks on the hosted JQT/CKB market and start with one independent tester using a qualified wallet profile. Collect their feedback and canonical receipts, resolve defects and run final regressions. Reuse the existing wallet qualification and deployed contracts. [P1.3 wallet evidence](BRANT_P1_3_C_ACCEPTANCE.md) · [P1.4 trial plan](BRANT_P1_4_TRIAL_CHECKLIST.md)

The preview hosting authorization covers the application. Contract changes and deployments require separate authorization. Owner-controlled public Pudge signing and submission require individual approval for each exact transaction. Confirm the Railway production autodeploy gate before pushing. [Direction lock](../BRANT_DIRECTION_LOCK.md) · [Engineering rules](../AGENTS.md)

## 2026-12-29 UTXO Global candidate settlement

- **Verified on JQT/Pudge.** The installed UTXO Global extension rejected one request, then settled a separately approved Buy and Sell. The Sell reconciled to 18.99 CKB net and a 7 JQT custody entitlement. Restart, browser reload and account switching preserved the verified Sell. [Acceptance evidence](BRANT_P1_3_C_ACCEPTANCE.md#browser-account-switch-and-reload-completed)
- **MetaMask.** The owner reported rejecting the isolated review. Independent node checks verified that all five inputs remained live and the reviewed transaction was unknown. The wallet callback was not retained. [Rejection record](BRANT_P1_3_C_ACCEPTANCE.md#rejection-results-and-unsigned-jqt-buy)

## 2026-12-29 JoyID acceptance

- **Verified on the separate Pudge JQT candidate.** One real JoyID Testnet main key completed rejection without submission, Buy, Sell and independent withdrawal with the Brant application backend offline. Canonical reconciliation found 1 JQT in the JoyID-owned output and zero JQT in that owner's custody entitlement. See the [confirmed withdrawal and retained evidence](P13C_PUDGE_JOYID_CANDIDATE_PLAN.md#confirmed-independent-withdrawal).
- At the JoyID checkpoint, UTXO Global candidate acceptance and the isolated MetaMask rejection were still pending. The later [wallet checks](BRANT_P1_3_C_ACCEPTANCE.md#final-acceptance-checkpoint-from-3a04d06) record their results. P1.4 requires separate authorization.

## 2026-12-28 JoyID decision

- **Verified.** A real JoyID Testnet main key connected and was bound to the isolated lock. JoyID blocked the isolated Buy's transaction digest in its message-signing flow. The Buy was absent from the node and the 500 CKB funding cell remained live. The connection preview retains the review and disables approval. See the [connection checkpoint](P13C_ISOLATED_STARTUP.md#real-joyid-connection-checkpoint).
- **Verified in isolation.** The currently live Pudge JoyID executable set completed the main-key Buy, Sell, restart reconciliation and backend-off withdrawal with simulated credentials and an explicit snapshot policy. The public candidate pins still reject the two replacement hashes. See [snapshot behavioral qualification](P13C_ISOLATED_STARTUP.md#pudge-snapshot-behavioral-qualification).
- **Local candidate prepared.** The separate Pudge profile is built and its live dependencies were verified read-only. The native snapshot exercised CCC raw transaction signing with an offline P-256 credential, strict review checks and independent recovery. Review the [publication and acceptance plan](P13C_PUDGE_JOYID_CANDIDATE_PLAN.md) before preparing a public publication transaction. Contract publication, market initialization and each public spend retain separate approvals.

## 2026-12-26 checkpoint

### 2026-12-27 follow-up

- Legacy public Pudge UTXO Global Buy, rejection and Sell are recorded in the [acceptance evidence](BRANT_P1_3_C_ACCEPTANCE.md#utxo-global-signing-boundary), including reload reconciliation and the Buy approval sequencing exception. Isolated candidate UTXO Global remains unqualified because the installed extension alters the reviewed dependency list.
- JoyID read-only provenance replay verified all five archived binaries against the archive SHA-256 manifest and candidate code pins. All five active CCC-resolved Pudge dependency cells were live. The primary and first auxiliary executable still differ from the candidate pins. The remaining three match. Local evidence `joyid-dependency-provenance-1798369158344.json` has SHA-256 `7257f8a801ccbfc330234f5a386167b67642144ad5d6dbe46bfa8e2e99945f88`.
- Prepare the isolated JoyID P-256 main-key transaction and recovery path using the five retained executable and type pairs at fresh canonical isolated outpoints. A real passkey approval follows native transaction construction and dependency verification. Live replacement executables require separate qualification before admission. Do not request owner passkey approval while trade and recovery construction are unavailable.
- The [isolated JoyID preflight](P13C_ISOLATED_STARTUP.md#joyid-dependency-preflight) passed its retained-binary RPC fixture regression and blocked the restored chain because the primary pinned JoyID Type ID has no live outpoint. The restored chain remains suitable for its verified OmniLock fixture. JoyID requires a fixture that actually carries the five verified executable and Type ID pairs before enabling the transaction and recovery routes.
- Usability issue to reproduce separately. After the legacy Sell, reload briefly showed “Balance unavailable.” Retry restored the displayed 28,047.80996596 CKB maximum single-Cell budget. The trade remained canonical, the RVK entitlement was zero, and the underlying request failure has not been captured.

- **Verified on the previous isolated chain:** The installed MetaMask extension completed Buy, Sell and backend-off withdrawal. The withdrawal was committed at block `0x70` as `0xb121622d0961c61e1837545758b8cc693e5cdd836e0c46c464b7342754b98bde`. The retained receipt is in the operator's local P1.3-C archive. Real rejection evidence remains inconclusive.
- **Verified on the replacement isolated chain:** The pinned runner completed the native OmniLock and mixed-wallet lifecycle under genesis `0x8dadccf671d3dc230403c9149e3ac7856e4ffb946d4e6b59397df8bacdd9067d`. Its database is in WSL under `~/.local/share/brant-p13c-chains/trade-gate2-WOSRVO/chain`. The live runtime fixture and checksums are in the operator's local P1.3-C runtime directory. Historical receipts belong to their original chain.
- **Verified before wallet signing:** Brant prepared a 1 ATM Buy from one mature UTXO Global-owned plain cell for 21 CKB and a 0.01 CKB fee. CCC signer preparation preserved the reviewed transaction hash and proof witness and added the expected signature placeholder. Commit `c189c39` resolves the isolated secp dependency. No consolidation is needed for this Buy.
- **Open:** Observe the installed UTXO Global rejection before requesting the approved Buy and Sell. Verify canonical settlement, balance reconciliation, account changes and reload. JoyID passkey trade and recovery acceptance, Railway auto-deploy verification, public Pudge qualification and P1.4 authorization remain open.

## 2026-12-20 checkpoint

Executable regressions and the candidate build passed. P1.3 remains partial because the installed UTXO Global and MetaMask extension ceremonies, JoyID P-256 main-key lifecycle and owner-approved independent withdrawal are still open. Use [BRANT_P1_3_EXECUTION_20261220.md](BRANT_P1_3_EXECUTION_20261220.md) for the exact evidence boundary and [BRANT_P1_4_TRIAL_CHECKLIST.md](BRANT_P1_4_TRIAL_CHECKLIST.md) for the prepared PM review. Do not mark P1.3 or invite P1.4 users until those gates are individually accepted.
