# P2.3 Gate 0 native JoyID qualification

**Verified on isolated CKB 0.210.0.** The gate used disposable P-256 WebAuthn fixtures for three distinct JoyID main-key accounts acting as maker, taker, and community beneficiary. It used the P2.2 collector, order and flat Maker Vault binaries from `757bfde`, and built the launch candidate with both the collector pins and the isolated JoyID profile. The platform claimant used secp256k1.

The fee gate checked the wallet witness against the exact serialized WebAuthn size on every approval. All 20 signed reviews, including estimates that did not commit, used a 348-byte wallet lock payload, with no increase from the reviewed serialized transaction size. It checked wallet indices 0 through 6 and preserved settlement, proof and referral witnesses byte for byte. A SubKey identity was rejected before the fixture could sign. These measurements apply to the fixture's authenticator data and origin.

The runner verified two independent order fills, including a referred sweep, a partial fill and later maker cancellation, a vault partial fill followed by full execution and maker exit, an independent one-shannon community claim merged with existing funding, referral revocation, and custody withdrawal after collector closure. The fee gate also checked that fee-enabled buy and sell transactions allocated the configured shares.

Fee gate genesis `0x68ef5ac41e4bf56ad596c78f45c63f57c54192656d8532d5519ad2623a356476`.

| Committed operation | Transaction hash | Serialized bytes | Estimated native cycles | Network fee (shannons) |
| --- | --- | ---: | ---: | ---: |
| Two-order referred sweep | `0x63a26bd615e1d5e6f35ef93a0d718d752465745d5a15a927a76f1b3d9ae03836` | 2,619 | 7,083,278 | 10,000 |
| Partial order fill | `0xa16f2f182de39f90c79140ed672cd8b31837dccc9b868f839db58a1804e4e29e` | 2,232 | 7,007,499 | 10,000 |
| Partial vault fill | `0x7098b87b846a2dd30c5d756488636b2f64775a3c8a1be221e960ee918aac4c9e` | 1,946 | 6,899,545 | 10,000 |
| Final vault fill | `0x2271a9304eef0d98aed1ca637880d529ce40441e6a724fd97451be8a9273995d` | 1,998 | 6,981,322 | 10,000 |
| One-shannon community claim | `0x0589a36367a05e380bfeac6145539d92708126804f0a839902272d37013df689` | 935 | 6,819,160 | 10,000 |
| Maker cancellation | `0x16e942d51de6ce089c3843578542ead59d808c31fc926fa832431ea36127de4d` | 1,632 | 6,842,599 | 10,000 |
| Vault exit | `0x76691e564c1999f64be9d794cc86822f250d4804a66acbb3e7eb1e4e4545e274` | 1,109 | 6,893,626 | 10,000 |
| Collector launch | `0x3f70efc517262cee5977976156c549a92ea000ab865e0f8de961bef54e97ed0b` | 2,472 | 9,173,664 | 10,000 |
| Referred launch buy | `0xc0341020aaec203456beaf78f3b9ea9c1357db347564ff0fb4052e5d4f5b9d36` | 3,255 | 9,442,459 | 10,000 |
| Launch sell | `0xe2b46157db95440e1c8d8268e3e58c8140c7dc8321243fdb09c7f1e815174529` | 2,974 | 9,391,461 | 10,000 |
| Independent launch withdrawal | `0x55fc86cb27c842affff22090f8b2dd9961891a09a34b34ef02af374b18d1f0dc` | 2,046 | 8,148,476 | 10,000 |

The separate P2.1 native regression ran with static fees enabled. It committed JoyID buy `0xccd6e32be76dfaa00b81143fd16fca505bea2afb7fcad22dc67feacd04f1b241` using two fragmented funding cells, sell `0x4f440ac0226ee05a22c4904f7b5593fa33d34d5f0aa3b73cab8d2f27932b5ac3`, and custody withdrawal `0x6aa47b95022ba0c1c547942fd504126fd3562ee13cd256cd703283ddb01ca4da`. Its genesis was `0x976f40e35f47c2aa30977ad1227eeb31d4bd4114b3e5e3e418b264ad979d38dc`.

## Reproduce

Use the pinned native toolchain, collector, and SMT builds from [P2.2 native execution](BRANT_P2_2_NATIVE.md). Set `BRANT_ISOLATED_JOYID_ARCHIVE` to the retained isolated JoyID dependency archive, `COLLECTORS` to the completed collector build (including `fee_candidate_pins.h`), `SMT_TOOL` to the built native proof tool, and `RUN` to a fresh local build directory. Run with Node 24 and the same Clang and LLD settings as P2.2.

```bash
lab=labs/trade-v2-token/phase2
BRANT_PHASE2_ISOLATED_JOYID=1 BRANT_PHASE22_LAUNCH_FEE_PINS="$COLLECTORS" \
  bash "$lab/build-candidate.sh" "$RUN/collector-launch"
BRANT_PHASE23_JOY_GATE=1 BRANT_PHASE22_FEE_PROBE=1 \
  BRANT_PHASE22_COLLECTOR_BUILD="$COLLECTORS" \
  BRANT_PHASE22_COMMUNITY_BINARY="$COLLECTORS/community_registration" \
  BRANT_PHASE22_FEE_LAUNCH_BUILD="$RUN/collector-launch" \
  node --experimental-strip-types "$lab/qualify-fixed-curve.mjs" "$RUN/collector-launch/fixed_curve_probe" "$SMT_TOOL"

BRANT_PHASE2_ISOLATED_JOYID=1 bash "$lab/build-candidate.sh" "$RUN/static-launch"
BRANT_PHASE2_WITH_FEES=1 BRANT_PHASE2_MARKET_BUILD="$RUN/static-launch" \
  node --experimental-strip-types "$lab/qualify-fixed-curve.mjs" "$RUN/static-launch/fixed_curve_probe" "$SMT_TOOL"
```

The runner writes private `qualification.json` records under `BRANT_PHASE2_EVIDENCE_ROOT` and prints the full path. The qualifying runs are `brant-phase2-curve-wejqwZ` and `brant-phase2-curve-sEy3BU`. Browser and live wallet acceptance belong to the later integration gate.
