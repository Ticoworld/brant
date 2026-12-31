# Brant P2.2 capital efficiency checkpoint

The fee and recovery follow-up is recorded separately. [P2.2 native fee custody and benchmarks](BRANT_P2_2_NATIVE.md)

The remote continuation and fallback both started at `d3a752bc3ddf4ad1e2e4da3e974e1f9fe34558ee`. Railway production source settings showed GitHub autodeploy disabled before the push. The fallback branch is `codex/brant-p2.2-fallback-d3a752b`.

## Hash-committed standalone orders

**VERIFIED on isolated CKB.** The compact order and receipt locks commit to their full terms, maker and lineage using the CKB hash. The root publication puts the opening in a wallet-signed extra witness. Each spend proves its input opening, and a recovering client derives the successor or payment opening from that spend's committed witness and input outpoint. A validating CKB node with canonical history and an indexer is sufficient to replay these openings, find live orders, and construct a maker exit. The fallback retains its existing contract identity and state format.

The secp256k1 maker and OmniLock taker swept a fractional Brant xUDT ask and an independently issued sUDT bid. Deposits were **156 CKB per order**, down from 268 CKB. The inputs therefore locked 312 CKB in deposits plus the 8.00000001 CKB bid principal and the ask inventory. No additional support cells were required per order. The taker funded their own outputs and 10,000 shannons of network fee, with zero additional maker-receipt sponsorship. The signed sweep grew from 1,843 to 1,983 bytes because the transaction carries openings. It used 1,613,231 estimated cycles. The recovery replay took 16.4 ms after the loopback node and indexer were ready. Two disjoint fills committed in one manually mined block. These are isolated measurements.

| Operation | Committed transaction | Signed bytes | Estimated cycles |
| --- | --- | ---: | ---: |
| Fund compact ask | `0x05d9268343a7dd630788778af02616f30cae63e37a5f5508faf10a575c450be8` | 1,143 | 1,665,686 |
| Fund compact bid | `0xd13a7752e4f86b52ea52b305a5695ac31a349a156fd4feb8363d722eab385a3a` | 780 | 1,651,868 |
| Atomic sweep | `0x3b4a665e6b400bc089a422c9158e530229dd882444dfd6828efe4f15e7e8609f` | 1,983 | 1,613,231 |
| Cancel partial ask and claim bid payment | `0xef5bc3c8a5d42228903d9f7db3b44ebd9f8d0a957679467391395d4cd080cb11` | 1,293 | 1,709,192 |
| Cancel partial bid and recover sUDT | `0x6eff1d8a9b88dcc2c7a6dbc37d7c57f856c1ce1105bbdb06ab4fd883984e4a91` | 932 | 1,648,758 |

Reproduce with the P2.2 harness and `BRANT_PHASE22_COMPACT=1`. The tested code hash is `0x634533367b9eafc1b50175ae6ba18e58a6973e4963a81903cdaffb481234f5dc`. Raw receipts are under WSL `~/.local/share/brant-phase2-evidence/brant-phase2-curve-1oLC5P`. [Baseline and build instructions](BRANT_P2_2_CHECKPOINT.md)

## Native maker vault and matched comparison

**VERIFIED on isolated CKB.** One vault cell holds both CKB and xUDT and commits to an ordered bid and ask ladder. Each fill verifies the committed previous book, exact remaining quantities, aggregate bid reserve and ask inventory solvency, net token and CKB settlement, and the next commitment bound to the spent vault outpoint. Proceeds stay in the successor. The maker can atomically replace the ladder or exit with the same authorization lock. Chain-only recovery replays the canonical publication and spends, including the maker's replacement and exit. Independent vault shards settle concurrently. The flat committed book makes all level data available in the transaction history and avoids an external SMT proof service. It pays linear witness costs even for sparse fills. An SMT variant has not been built or benchmarked.

The matched 50-level comparison used the exact `d3a752b` fallback executable, a size-optimized compact standalone build, and a size-optimized vault build on the same isolated genesis. Each had 25 asks and 25 bids with the same prices, 25 tokens of ask inventory, and 25.000006 CKB of bid principal. One transaction filled half of every level in each case. The taker bought and sold 12.5 tokens, paid 12.50000025 CKB net consideration and 0.001 CKB network fee, and funded zero maker-receipt capacity. Deposit and bid principal are both included in the per-book total.

| Engine | Per-book deposits | Per-book locked CKB | Shared engine code capacity | Book plus engine code | Signed fill bytes | Estimated fill cycles | Recovery |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `d3a752b` standalone | 13,400 CKB | 13,425.000006 CKB | 6,368 CKB | 19,793.000006 CKB | 22,075 | 11,608,317 | 341.9 ms |
| Compact standalone | 7,800 CKB | 7,825.000006 CKB | 13,712 CKB | 21,537.000006 CKB | 23,775 | 13,855,411 | 526.0 ms |
| Maker vault | 155 CKB | 180.000006 CKB | 13,512 CKB | 13,692.000006 CKB | 3,680 | 2,154,462 | 22.0 ms |

The shared engine code cells were funded once per executable and occupied 6,209 CKB, 13,553 CKB and 13,353 CKB respectively. Each method used the same pre-existing xUDT code, secp code, secp data and dep-group cells. They locked 1,248,734 CKB together on this fixture and occupied 1,134,625 CKB. Adding those four full shared cell capacities gives 1,268,527.000006 CKB, 1,270,271.000006 CKB and 1,262,426.000006 CKB respectively if each book is charged for a separate copy of every dependency. Future books using the same executable incur neither set of shared deployments again. The compact book saved 5,600 CKB of per-book funding, but its bigger executable more than offset the saving for a dedicated 50-level deployment. No additional live order or vault state cells were required beyond the 50 order cells or the single vault cell. Publication witnesses occupied historical transaction bytes. Signed publication sizes were 14,962, 17,262 and 3,077 bytes respectively. Recovery timings read all 50 standalone orders sequentially, or replayed the vault's whole book including a second batched spend, after the isolated node and indexer were ready.

| 50-level fill | Canonical transaction |
| --- | --- |
| `d3a752b` standalone | `0x4d55a5d28ce2f26c7005dcfbe2ed86d6e9717356d4f8dcc2fb87e262feee9f25` |
| Compact standalone | `0x244495f9f56ac6de2d77a14bcf2374119ac72e7038a3a100475043d1c12f892c` |
| Maker vault | `0xbaf6218bdc732285a07d7b1b687af66c03766a9a998bc644940ceb21d200d159` |

| Vault levels filled | Locked CKB before fill | Funded ask inventory | Signed bytes | Estimated cycles | Recovery | Canonical fill |
| ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 256 | 283.00016256 | 128 tokens | 15,422 | 4,030,395 | 38.8 ms | `0x1b1d985dbe9d063e288d39933ecb90d1177023d35fc369de27f9a34398544556` |
| 1,024 | 667.00261632 | 512 tokens | 59,198 | 10,972,448 | 55.5 ms | `0x0dc529acd55a78e3f610c900a0817fa6d13c4e510f518087b425ff1a6ad25282` |

The three disjoint vaults settled in one manually mined block in 69.5 ms from submission to observation. One later transaction filled four levels across two vaults atomically, at 18,677 bytes and 3,560,544 cycles (`0xc9f20c747f30b0efbe3a9ea9fd42af6492502c9a8a5db1b89bcb99e2fdac26bd`). The three vaults then exited. The 50-level vault first atomically replaced its 50-level ladder with 25 levels (`0x9ec8e1b9ae88da3edfed6011dd012609aa5575847ea86efd06cfd3d08637df6f`). An insufficient successor capacity case was rejected by the native lock even though the transaction conserved total CKB. The 1,024-level publication originally failed the standard secp per-witness limit. Wallet-signed extra witnesses now split the publication at 32 KiB boundaries. Tests did not establish the maximum sweep, or a latency prediction for public networks.

The size build used `BRANT_ORDER_OPT=-Oz`. At `-O2`, the vault's 1,024-level transaction used about 9.98 million cycles and its shared code cell locked 15,512 CKB. The size build lowered that one-time lock by 2,000 CKB at about 10.97 million cycles for the larger sweep. The size build's vault code hash is `0x08ba3b7e3b9a0ba9735e4e77c66b23cf94ce1d5f9b0489a90a7ac94efd2e2086`. Raw receipts and all supporting-cell outpoints are under WSL `~/.local/share/brant-phase2-evidence/brant-phase2-curve-dKad2n`. The throughput build is under `brant-phase2-curve-mBmSZl`.

## Fee arithmetic and remaining settlement work

**VERIFIED in a native probe.** Fourteen cases exercised secondary and launch-rate fee arithmetic, exact community and platform splits, sub-shannon carry, and the u64 gross boundary. Native C and TypeScript agreed, and the native probe rejected an incorrect allocation. The transaction was `0x7fdd832cecea4f9e550518085eb3139eef71f94c6130dec6957de1bf2181ed81` and used 10,077 cycles. The probe has no fee custody powers.

**VERIFIED on isolated CKB.** The community registration type bound an exact payout lock hash to a maker-authorized input and a unique output identity. A separate transaction authenticated the payout from the live registration as a read-only dependency. The native scripts rejected unauthorized registration and an incorrect payout. The registrar later revoked the registration. The registered record occupied 190 CKB in the secp fixture and remained outside the order and vault collateral. No shared writable registration was required to verify attribution. Registration, lookup and revocation committed as `0xd421fa8423796bc818046d60aac7e8c3d50960c33df6d7dfa8b325310c21cff6`, `0xd88a27e7341a9049329ed3527ec7a10250d52039b8b6a799408396c72ba7c9f4` and `0x9a419b4b23492ef1a10f532ba4550332b6d0abb672ddec094dafc2c69f664026`. Raw receipts are under WSL `~/.local/share/brant-phase2-evidence/brant-phase2-curve-To2sOI`.

**UNIMPLEMENTED.** The native registration and fee arithmetic probes are qualified components. Secondary settlement still needs to bind the registry identity and actual fee proceeds to fills, carry those liabilities through full fills and cancellation, and support independently funded dust claims. Launch-market referral wiring remains open. The main custody decision is how a closed order or vault preserves both independently claimable dust revenue and independent recovery of any collateral holding that revenue, without introducing a global writable account. The existing launch fee contracts keep their current behavior and identities.

## JoyID and reservation qualification

**VERIFIED on isolated CKB.** A pinned software JoyID main-key fixture signed the taker side of a compact two-market sweep with three independently reserved wallet inputs. The same SQLite journal refused a duplicate reservation, retained the three inputs after the journal was reopened, refused premature release, and cleared them after canonical inclusion. Secp maker cancellation and receipt recovery also committed. The native contracts rejected a tampered order opening and a tampered vault book commitment. JoyID sweep `0x2661189e5c3b1624205e01fda87a62255ddcadddeef5f26abba4ecae6a112c51` and maker exit `0x0c03b93023bdcdcec22027ff40a3a798a87f343fe099055d7bc001812a492d3b` are in WSL `~/.local/share/brant-phase2-evidence/brant-phase2-curve-ThUcg4`. The qualification used an isolated signer fixture. Hosted JoyID approval, reconciliation of submitted attempts that lose to competing spends, and independent security review remain open.

For the matched run, use `BRANT_ORDER_OPT=-Oz` when building the current order and vault binaries. Along with the existing P2.2 harness variables, set `BRANT_PHASE22_VAULT_BINARY` to the resulting `maker_vault`, `BRANT_PHASE22_BASELINE_BINARY` to the `funded_order` binary from the `d3a752b` fallback, `BRANT_PHASE22_COMPACT=1`, and `BRANT_PHASE22_FEE_PROBE=1` with a freshly built fixed-curve probe. Set `BRANT_PHASE22_COMMUNITY_BINARY` to the built `community_registration` to exercise registration separately or in the same node. For the isolated JoyID order path, use `BRANT_PHASE22_JOYID=1` with the existing pinned JoyID archive and build instructions from P2.1. The harness retains canonical receipts and code-cell capacities in `qualification.json`. [P2.1 build instructions](BRANT_P2_1_WORK_ORDER.md)
