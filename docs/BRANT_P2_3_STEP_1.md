# P2.3 Step 1 protocol and journal qualification

The isolated exchange API requires an explicit manifest with chain and genesis identity, pinned contract data hashes and dependency outpoints, canonical plain sUDT and xUDT dependencies, and the three qualified wallet profiles. Every API operation checks the configured node and dependency pins. The route is enabled only by local configuration. Existing product routes use their existing configuration.

Standalone quotes use authenticated publication and successor replay. The flat Maker Vault recovers the canonical publication and then replays successor fills. A page returns per-vault collateral, aggregate remaining liabilities, and individual executable quantities at exact live outpoints. Sweep reviews recheck those outpoints and use real wallet cells directly, including fragmented funding. CKB consensus and node transaction size determine the size budget.

The durable SQLite journal saves wallet funding, watched settlement and collector inputs, and the signed transaction before broadcast. A reopened journal can send the saved approval and release funding after canonical inclusion or a canonical competing spend. Pending transactions and local leases exclude busy collector shards. A missing or revoked registration, or exhausted community shards, routes the full fee to an available platform shard with an explicit disclosure. A nonzero fee still requires a live platform collector under the native contract.

## Verified native evidence

The combined Step 1 and P2.1 regression ran on isolated CKB 0.210.0 with genesis `0xa86a0e983411b568c05f2163dc3db7742c29af8f3e53aca2108817660e932e43`. The native runner saved the complete chain manifest, SQLite journal, and receipts in `brant-phase2-curve-5lyugH`.

- A referred JoyID sweep review used three 80 CKB cells without consolidation. Native estimation of the signed transaction measured 2,198 serialized bytes, 6,950,067 cycles, and a 2,202-shannon minimum fee. The fixture released this specific review after estimation.
- Saved approval `0xb4b582180aaef781acbc337cdddd72150e5cd4b7677d207c8d92ab6be0caca6a` submitted after reopening SQLite and subsequently released its funding on canonical inclusion.
- A second saved approval lost to `0xca83b2d00dea3e45d9edcc9f8bee736a1d622be10a0bf6a1030bc3d2fb7d0eae`. Reconciliation authenticated the winner and released the losing review's funding.
- Vault successor `0x93d88fca40234813881c9f0b0e270b8d85bab12bbfe1a891ea8690f2e178d45d:0` resolved to its original publication and reported four executable units for 1,667 shannons. Its live capacity was 155.00001667 CKB.
- A live pending pool spend excluded both of the winner's collector inputs. The selector retained community attribution by rotating to another shard. When both community shards were blocked, and again after registration revocation, the selector disclosed fallback and allocated all five shannons to the platform.

For reproduction, build both launch profiles and the collector profile following [Gate 0](BRANT_P2_3_GATE_0.md). Export `BRANT_PHASE23_EXCHANGE_GATE=1`, `BRANT_PHASE2_WITH_FEES=1`, and `BRANT_PHASE2_MARKET_BUILD` pointing to the static launch build. Set `BRANT_PHASE22_SUDT_BINARY` and `BRANT_TEST_OMNI_BINARY` to the pinned test artifacts documented in [P2.2 native qualification](BRANT_P2_2_NATIVE.md). Run the fee gate command. For local API use set `BRANT_P23_ISOLATED=1`, `BRANT_P23_RPC` to the loopback node URL, `BRANT_P23_MANIFEST` to the generated `exchange-manifest.json`, and `BRANT_P23_JOURNAL` to the path for a durable SQLite file.
