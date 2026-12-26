# Next work order — Phase 1 / P1.3

P1.1 / WO2 and P1.2 / TP03 are closed. The founder accepted combined baseline `1b4c613` on 2026-12-12. See the [milestones](BRANT_MILESTONES.md) and [release evidence](ui-redesign/QUALIFICATION.md).

P1.3-C isolated application integration was authorized from `da89320`. The [P1.3-C acceptance checklist](BRANT_P1_3_C_ACCEPTANCE.md) records the local previews, browser fixture trades, independent recovery preparation and remaining founder-operated checks. P1.3 remains partial.

Contract changes and deployments require separate authorization. Public Pudge signing and submission require individual owner approval for each exact transaction. The [direction lock](../BRANT_DIRECTION_LOCK.md) and [engineering rules](../AGENTS.md) govern Phase 1. P1.4 remains queued.

## 2026-12-26 checkpoint

- **Verified on the previous isolated chain:** The installed MetaMask extension completed Buy, Sell and backend-off withdrawal. The withdrawal was committed at block `0x70` as `0xb121622d0961c61e1837545758b8cc693e5cdd836e0c46c464b7342754b98bde`. The retained receipt is in the operator's local P1.3-C archive. Real rejection evidence remains inconclusive.
- **Verified on the replacement isolated chain:** The pinned runner completed the native OmniLock and mixed-wallet lifecycle under genesis `0x8dadccf671d3dc230403c9149e3ac7856e4ffb946d4e6b59397df8bacdd9067d`. Its database is in WSL under `~/.local/share/brant-p13c-chains/trade-gate2-WOSRVO/chain`. The live runtime fixture and checksums are in the operator's local P1.3-C runtime directory. Historical receipts belong to their original chain.
- **Verified before wallet signing:** Brant prepared a 1 ATM Buy from one mature UTXO Global-owned plain cell for 21 CKB and a 0.01 CKB fee. CCC signer preparation preserved the reviewed transaction hash and proof witness and added the expected signature placeholder. Commit `c189c39` resolves the isolated secp dependency. No consolidation is needed for this Buy.
- **Open:** Observe the installed UTXO Global rejection before requesting the approved Buy and Sell. Verify canonical settlement, balance reconciliation, account changes and reload. JoyID passkey trade and recovery acceptance, Railway auto-deploy verification, public Pudge qualification and P1.4 authorization remain open.

## 2026-12-20 checkpoint

Executable regressions and the candidate build passed. P1.3 remains partial because the installed UTXO Global and MetaMask extension ceremonies, JoyID P-256 main-key lifecycle and owner-approved independent withdrawal are still open. Use [BRANT_P1_3_EXECUTION_20261220.md](BRANT_P1_3_EXECUTION_20261220.md) for the exact evidence boundary and [BRANT_P1_4_TRIAL_CHECKLIST.md](BRANT_P1_4_TRIAL_CHECKLIST.md) for the prepared PM review. Do not mark P1.3 or invite P1.4 users until those gates are individually accepted.
