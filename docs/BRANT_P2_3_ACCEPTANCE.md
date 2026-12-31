# Brant P2.3 isolated browser acceptance

P2.3 passed the isolated native and browser gates. The browser suite drove the production build against CKB 0.210.0 with disposable secp256k1, OmniLock flags `0x00`, and JoyID main-key fixtures. It recorded 22 canonical transaction receipts and no uncaught browser errors. The original P1.4 Ulegend commits remain on local branch `codex/brant-p1.4-ulegend` at `a3ce9cc`. The hosted JQT preview was left untouched. Railway displayed **Auto deploy is disabled**. No Pudge transaction was submitted.

The browser verified an eight-decimal fractional launch, import of a canonical external plain xUDT, a referred curve buy, a two-level Maker Vault sweep, vault replacement and exit, and standalone cancellation. It published a community registration with signed featured-market metadata and a shareable referral link, checked the campaign view, and claimed collectors. A pending spend of the community collectors and a subsequent registration revocation both disclosed platform fallback in the wallet review. The sweep tests also verified stale-outpoint rejection and live depth refresh.

The winning fill was `0x3c4d1758b9fd3f594730c1635389c3ded3ee6a0de9737a15d268d082410ce13f`. The browser retained the losing approval `0xb7e4ab6b03e6c66124677820f1b3383e12b1a519809dcb51139ddb80929c5a43` until its canonical competing spend was known. After reload it displayed the outcome without asking the wallet to sign again.

The test stopped Next.js and verified that its port refused connections. Loaded browser sessions then independently cancelled a secp256k1 order, withdrew OmniLock custody using a locally generated proof, and closed JoyID collectors. All three transactions committed through direct CKB RPC.

## Execution measurements

Fees are the differences between canonical input and output capacity. Bytes are the signed transaction serialization. Cycles are reported by the validating node. The two-level vault locked 155 CKB of maker capacity plus three tokens and executed all three for 11 CKB gross. Community registration separately funded 404 CKB, including the registry cell and two 106 CKB collector shards. The fee split uses recipient-funded shards.

| Operation | Bytes | Cycles | Network fee (shannons) |
| --- | ---: | ---: | ---: |
| Fractional launch | 2,002 | 3,785,016 | 2,006 |
| Referred launch buy | 2,844 | 3,980,980 | 2,848 |
| Vault replacement | 1,061 | 1,689,202 | 1,065 |
| Two-level vault sweep | 1,873 | 1,663,057 | 1,877 |
| Contended collector fallback | 1,439 | 1,606,469 | 1,443 |
| Backend-offline secp256k1 cancellation | 858 | 1,688,309 | 862 |
| Backend-offline OmniLock custody withdrawal | 1,635 | 2,800,029 | 1,639 |
| Backend-offline JoyID collector claim | 975 | 6,794,312 | 979 |

[Complete receipt index](BRANT_P2_3_BROWSER_RECEIPTS.json) includes genesis, transaction and block hashes, measurements, and the digest of the retained raw browser report. The native runner retained the raw chain, browser screenshots, journal and proof request in `brant-phase2-curve-1wg0wN`.

## Reproduce

Use the native artifacts from [Gate 0](BRANT_P2_3_GATE_0.md) and the [Step 1 manifest qualification command](BRANT_P2_3_STEP_1.md). Build Next.js with `npm run build --prefix apps/trade-testnet`. In the same isolated native environment, set `BRANT_PHASE23_BROWSER_GATE=1` when running the Step 1 command. Provide `BRANT_P23_CHROMIUM` if Playwright Chromium is outside its default cache. The script starts and stops its own loopback app process and writes the full report to the run's evidence directory. The production build and the fixed-curve, fixed-market fee, funding journal, and atomic deployment configuration suites passed.

The older claims-app `test:native` runner reached native creation, enrolment and activation. Its final section expects the former “Find markets” and “CKB-backed claims” journey on the root route. That route already served the token-market screen at `757bfde`, and the historical browser section did not pass in this run. Its assertions were left intact.

## P2.4 readiness

The isolated exchange is ready for P2.4 preview preparation. Before any public preview, select the reviewed public contract and dependency identities, qualify real wallet approvals on the target network, and obtain separate approval for publication and fee activation. The current browser gate uses fixture wallets and an already loaded page for recovery with the app offline. Community campaign statistics cover confirmed attributed trades recorded by this exchange. A nonzero fee still requires an eligible platform shard under the selected native contract.
