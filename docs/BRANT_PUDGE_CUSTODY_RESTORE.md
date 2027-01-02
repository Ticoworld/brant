# Pudge contract custody

## Verified RVK recovery

- The original RVK custody code at `0x573be2deb4bd7cd28679e5f30a194b2774fd674bd4d96844898cc25dcc49897e:0` was spent by `0x06bc0aaa49670ff3633ac14126347b48b78d3046cb0280ac4c943d075d4ba9a7` in block 23,579,919. Both live RVK custody state cells were recovered separately from canonical lineage.
- The owner-signed restore committed in block **23,580,191**, block hash `0xc29d9695d93fcb37c09c23a20c407caf6a24c7b89fed432035055cd40da2575b`. The replacement cell is `0x3d933d5b4152cdc0e0928355846cc4f2d21dfc97f02301166e39e95e1744f74d:0`. Its 53,632 bytes match the historical output exactly. The CKB data hash is `0xeb824875d13277957fbca6b683cfb20d7a3232de4d1737fe5a3a20dbad858000`.
- The transaction spent only Main's BPT issuance change at `0x694b5bc1db23ab199d7e5f95b91b78e042457e04edbc2070ca2c049f3c40a5ea:1`. It deposited 53,693 CKB in the new code cell, paid 0.00054096 CKB in fees and returned 146,164.99945302 CKB to Main.
- Receive 2 uses lock hash `0xb490e89c0621dd784159f1978a0533477dbbd03439557728f1053df1f5230574`. Its four pre-existing cells comprised 61, 100 and 61 CKB of plain capacity and one 23,661 CKB data-bearing cell. None was an input. Keep all four outside the Brant migration and reserve Receive 2 for deliberate custody operations.
- All 12 code outputs at the Phase 2 publication `0x3554dbee576113943caa0cb0938cf3b2bcedb973112c60dc068a117660364dcb` were verified live against the release manifest. The four other legacy RVK code cells were live. Main continues as the operational and fee wallet.

## Migration plan for the remaining cells

1. Inventory each Brant dependency and its consumers. Include active and fee-free manifests, saved reviews, dep groups, standalone recovery bundles and any contracts that inspect specific dependency outpoints. Verify each output against its release hash, canonical inclusion and live data. Scope the inventory by Brant publication and manifest, since wallet ownership alone can include unrelated projects.
2. Publish byte-identical copies from explicitly reviewed plain Brant change or dedicated funding. Set the code output locks to Receive 2 and return ordinary change to Main. Keep the original outputs live. The 12 Phase 2 copies require **231,596 CKB** of overlapping code capacity at the same standard-signature lock size. Fees, any change-cell minimum and the four remaining legacy RVK copies are additional. The known restore change alone is **85,431.00054698 CKB short** of copying all 12 simultaneously before fees. Confirm additional dedicated funding or stage batches with independent confirmation.
3. For each copy, verify the genesis, canonical block, exact bytes, live outpoint, same script identity and Receive 2 lock. Exercise ORCH and BPT reads, transaction construction, recovery with the app backend unavailable and fee claim paths on the new pins. Verify existing reviews continue resolving through their original outpoints. Keep a rollback manifest with the original pins. Retain the current JQT application and its independent recovery configuration until its dependencies and release are independently verified.
4. Use an explicit outpoint exclusion list alongside the funding rule that ordinary CKB inputs must be untyped and carry empty data. Review every custody transaction by exact input, output and code hash. Receive 2 uses a standard single-signature lock. Its separation protects routine Brant funding but a deliberate signature from Receive 2 can still spend its code cells.
5. Reclaim old code deposits only under a separate owner-approved transaction after consumer and pending-transaction checks. Keep an old output live indefinitely where an existing client, recovery artifact or dep group cannot migrate safely. QuotaCell inputs, market state cells, maker liquidity, collector balances and recovery journals are outside the migration.

## Consolidated Contract Vault preflight

The owner designated Receive 2 as **Contract Vault**. A read-only Pudge preflight checked all 21 remaining originals against their canonical publication bytes and data hashes. The existing RVK custody replacement remains live in Contract Vault and is already in custody.

| Remaining copies | Code cells | Capacity |
| --- | ---: | ---: |
| Phase 2 | 12 | 231,596 CKB |
| RVK | 4 | 61,540 CKB |
| JQT | 5 | 160,305 CKB |
| Total | 21 | 453,441 CKB |

At 1,000 shannons per 1,000 bytes and with one additional Main funding input, the fee estimate is **0.00454908 CKB** for a **454,908-byte** fee-accounted transaction. The node reported a 512,000-byte transaction size limit. Minimum Main change is 61 CKB, bringing the estimated funding requirement to **453,502.00454908 CKB**. The two verified Brant-derived Main inputs total **167,857.99845302 CKB**. The shortfall is **285,644.00609606 CKB**. Both remaining live plain Main outputs from the funding audit are excluded, together with every existing Contract Vault cell and all contract, market and collector cells. New funds must be identified by their exact public outpoint.

The [preflight script](../apps/trade-testnet/scripts/prepare-pudge-contract-vault.mjs) verifies the pinned Pudge network, source bytes and liveness, known-script dependencies, confirmed funding provenance, transaction bounds and pending spends. It emits an unsigned review only when eligible funding covers the copy. The [loopback signing server](../apps/trade-testnet/scripts/serve-pudge-contract-vault.mjs) requires the reviewed hash and the owner's signature, checks the same preserved inputs and outputs, and records the signed attempt before submission. It verifies each replacement under the Contract Vault lock after canonical confirmation and rechecks the originals.

After confirmation, stage the Phase 2 manifest with only the 12 Brant outpoints replaced. Compare the genesis, script/data hashes, token and wallet pins and fee policy with the original manifest. Keep the old manifest available for open reviews. For RVK and JQT, retain their original publication and initialization references for canonical replay. Apply the replacement outpoints only to new transaction builders and independent recovery verification. JQT's hosted app continues to reference its existing live dependencies until a JQT cutover is separately verified. The copy step does not publish a runtime, change a market or reclaim an original cell.

## Contract Vault manifest and recovery check, 2027-01-02

- **VERIFIED (read-only Pudge):** Publication `0x44b14d5fa5befc27cbd31c771943f2150a5dabdd0bf5fba2571d8bda9c3f9030` is committed in block 23580837. All 21 copies and all 21 originals were live with identical bytes. Nothing was published again and no original was retired.
- **VERIFIED:** The staged Phase 2 manifest differs from the original only in the 12 code outpoints. The original manifest is kept as `p24-pudge-runtime-manifest.json` for rollback.
- **VERIFIED (read-only recovery):** RVK (15 trades, 255 CKB reserve) and JQT (13 trades, 99 CKB reserve) recovered to the same state from the originals and from the copies.
- **VERIFIED (unsigned construction):** Curve buy, launch, maker close, maker replace, order, community registration, reward claim, book buy and book sell were built on both manifests.
- **DERIVED:** The copies execute the same way because their bytes and data hashes are the same. No signed transaction has run against the Phase 2 copies yet.
- **NOT EXERCISED:** ORCH custody withdrawal and ORCH sale on the copies. No wallet holds ORCH in custody.
- **VERIFIED:** CKBT, launched against the earlier custody cell that has since been spent, recovers again (17 trades). Published markets now use the registered live copy, still checked by data hash.

Live pins move with `BRANT_LEGACY_CONTRACT_VAULT=1` (RVK and JQT) and the vault manifest (Phase 2). Setting it to `0` and restoring the original manifest rolls back. Do not retire the originals: saved reviews and independent recovery files can still name them.
