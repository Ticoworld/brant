# Brant P2.2 capital efficiency checkpoint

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
