# P2.3 Step 2 consumer exchange

The isolated `/exchange` route offers market discovery, an eight-decimal fractional launch, import from a canonical plain token output, wallet review of standalone and vault trades, maker publication and exit, and community registration and claims. Marketplace labels and decimals for imports are user-supplied display metadata. Imports resolve the asset from the committed output and enforce the pinned plain token profile. A launch publishes its catalog entry after journal confirmation.

Communities select featured markets in their wallet-signed registration. Referral links identify the registration output. The community campaign view counts confirmed trades recorded through this exchange and attributes them within the selected time window. It includes live collector fees and refundable funding. Claims may merge multiple shards with ordinary wallet funding in one approval.

The recovery screen builds standalone exits, vault exits and collector claims using direct local CKB RPC. For an independent custody withdrawal, save the request from the recovery screen and run the Phase 2 proof tool locally. Load the resulting proof in the same screen, review the outputs and approve with the wallet.

```bash
"$SMT_TOOL" proof-phase2 brant-withdrawal-request.json brant-withdrawal-proof.json
```

## Native qualification

The Next.js production build passed. The product runner qualified secp256k1 makers, an OmniLock flags-`0x00` taker, and a JoyID main-key community wallet on isolated CKB 0.210.0. It verified the committed external xUDT import, a signed community selection and time-bounded payout view, a launch and withdrawal, vault replacement and final exit, an independent cancellation, and a merged collector claim. Set `BRANT_PHASE23_PRODUCT_GATE=1` in the [Step 1 command](BRANT_P2_3_STEP_1.md) to repeat the run.

Genesis `0x7502af8887b222b6d20c625b500341540b98663fe292dc28e0ee541003fdde7e`. Receipts and measurements are in `brant-phase2-curve-K0MFOy/qualification.json`.

| Operation | Transaction | Bytes | Estimated cycles | Network fee (shannons) |
| --- | --- | ---: | ---: | ---: |
| Community registration with featured market | `0x3d3bd1a728fb29ab07c9499a078a3dda621216c9c202d123b526f709596194e5` | 1,433 | 6,827,060 | 1,437 |
| Fractional launch | `0xa551db7a3f9f6fc50d7bc826021452fc867951a08de55dd1b0be0937fcd7923a` | 2,002 | 3,771,053 | 2,006 |
| Referred launch buy | `0x4f63057e9d5f75747c261339e5e42f9a33d8b9c7923a745465b9905c1dcceb27` | 2,844 | 3,962,786 | 2,848 |
| Custody withdrawal | `0xe1aea12663d4a25be07eb3f1a9136a3c2d91db772649dd14443fdca5f401561e` | 1,635 | 2,797,381 | 1,639 |
| Vault replacement | `0x1334711bcdb48accb45ab7e9c16c2b89b7a5458745fbd011f22487fc747d461c` | 1,230 | 1,683,283 | 1,234 |
| Vault fill | `0xb6f20553621f1ff2871a684838df0dc5d5b2755fc1856f4b416724e70c4d1a8b` | 1,816 | 1,652,763 | 1,820 |
| Merged fee claim | `0x15708bf6b5dcb395116583cd116ecbf9c2995bfd80ada1d6144e91d18e3c227a` | 975 | 6,825,384 | 979 |
| Vault exit | `0x658096bd3220d105335f4cf0315921e36ecd30204c14a7733771c4a7a2ed79f2` | 639 | 1,676,312 | 643 |
| Independent order cancellation | `0xb4d0ba54eee9b9726ad64efd2a2ba3982a5dcc3c019954a447c18c00f6bde2e4` | 858 | 1,670,840 | 862 |
