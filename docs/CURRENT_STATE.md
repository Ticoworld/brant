# Current state — evidence record

**Phase 2 branch.** Isolated P2.1 engineering proceeds on `codex/brant-phase-2` alongside the hosted P1.4 trial. The Phase 2 record documents the candidate contract family, native receipts, fee accounting, and wallet and release boundaries. [P2.1 work order](BRANT_P2_1_WORK_ORDER.md)

P1.1 / WO2 and P1.2 / TP03 are closed. PM closed P1.3 from `e1b7a9f` within the scope of the [wallet evidence](BRANT_P1_3_C_ACCEPTANCE.md). Execution of the [P1.4 trial plan](BRANT_P1_4_TRIAL_CHECKLIST.md) is authorized and Phase 1 remains open.

## Brant product integration, 2027-01-02

Phase 2 trading, orders, Maker Vaults, launches, token listing, community rewards and recovery now live in the P1.4 screens. The engineering desk at `app/exchange/exchange-app.tsx` remains for the isolated runner.

- **VERIFIED (browser, live Pudge, no signing):** `tests/phase2-hosted-ui.mjs` passed on the local production build for guest desktop, guest mobile, Chinese, wallet mobile and wallet flows. The wallet fixture shows a public address, holds no key and declines every request. Buy, sell, order, launch and community reviews were prepared. A declined approval was reported and nothing was sent.
- **VERIFIED (hosted):** The same five browser runs passed on `brant-phase2-web`, deployment `578785bc-49de-4a9d-92b4-8f0443a9180f`, built from commit `56a80f6`, with the vault manifest. The volume and journal were kept and `brant-jqt-web` was not changed. To roll back, restore the original manifest in `BRANT_P24_MANIFEST_JSON` and set `BRANT_LEGACY_CONTRACT_VAULT=0`.
- **VERIFIED (measured against live Pudge, before and after):** curve buy preparation 8 to 8.7 s, now 0.7 to 3.1 s. Balance 2.5 s, now 0.8 to 0.9 s. Order depth 4.6 to 5.9 s, now 0.7 to 1.0 s, and milliseconds when warm. Market data is warmed when the server starts.
- **UNIMPLEMENTED:** No Phase 2 trade, launch, order or claim from the new screens has been signed on Pudge. Each needs the owner's wallet approval. The [acceptance session](BRANT_PHASE2_ACCEPTANCE.md) covers them all.
- **VERIFIED (native proof tests):** `tests/v2-pudge-init-proof.mts`, `tests/v2-pudge-history.mts` and `tests/v2-pudge-proof-route.mts` pass with tools built from `gate2/browser-proof` and `gate2/smt-tools`. The tests predated the configured launch-proof origin and the registered-market rule, so they now set that origin and assert that the unregistered rehearsal market is refused. `tests/v2-pudge-proof-live.mts` proves the registered RVK market against its live custody cell, read-only.
- **VERIFIED (JQT on two services):** `brant-phase2-web` and `brant-jqt-web` keep separate databases. On 2027-01-02 both recovered the same JQT custody root, inventory and 13 trades from the chain. A contract cell can be spent once, so two trades on one state cannot both settle. Three defects in the product were fixed: JQT did not see Phase 2 submissions, did not see cells that pending transactions were spending, and left a trade that lost a race pending forever. `tests/jqt-cross-service.mts` covers them with a simulated node. `brant-jqt-web` still runs the earlier release without these fixes and can no longer load RVK, because its custody code moved.

- **VERIFIED (Railway settings):** Railway stopped reading `railway.toml` on 2027-01-01, and the health check was missing from the live service. `healthcheckPath=/api/health` and its 120 second timeout are now set on `brant-phase2-web`. Sleep, one replica and the `/data` volume were already service settings. `requiredMountPath` was not accepted as a service setting, so nothing enforces the mount. `brant-jqt-web` was left alone and has no health check.
- **VERIFIED (found in the wallet session, 2027-01-02):** UTXO Global declines with a plain object, which Brant showed as `[object Object]`. A wallet change dropped Brant's connection while the wallet popup kept it, and closing that popup was reported as a rejection. One node response that never arrived blocked every request sharing it, seen on the local preview. All three are fixed and covered by `v2-utxo-global-adapter.mts`, `exchange-chain.mts` and the hosted browser runs. The rejection message still needs confirming with the real wallet.
- **VERIFIED (fee collectors):** the platform wallet owns only two collectors, and every trade with a fee needs one. An unscoped claim from that wallet is now refused. `tests/exchange-platform-claim.mts` covers it.

Build with `R7_NEXT_DIST_DIR=.next-product-audit` and `NEXT_PUBLIC_BRANT_JQT_TRADES=1`, then run `node scripts/serve-brant-preview.mjs`. Add `--submit` to allow wallet-approved sending and `--original-cells` to use the rollback manifest. Migration details are in the [custody record](BRANT_PUDGE_CUSTODY_RESTORE.md#contract-vault-manifest-and-recovery-check-2027-01-02).

## P1.3 execution checkpoint — 2026-12-20

- **VERIFIED:** From checkpoint `01af767d3d7b9f607aec4480e468f9cbffb98871`, the Brant typecheck and production build passed. Accounting, curve, transaction-layout, lineage, production-gate, concurrent-buy replay and market-service cold/restart/successor/stale-anchor recovery regressions passed. The exact evidence boundary and commands are recorded in [BRANT_P1_3_EXECUTION_20261220.md](BRANT_P1_3_EXECUTION_20261220.md).
- **VERIFIED (retained isolated evidence):** The P1.3-B archive preserves native mixed `data1` OmniLock and standard-secp settlement, exact-code republication and withdrawal receipts. The `data1` owner identity is distinct from the standard CCC MetaMask type-hash identity even when the EVM address and args are the same.
- **OPEN:** The installed UTXO Global extension and MetaMask extension ceremonies have not been accepted in this checkpoint. JoyID's real P-256 main-key ceremony, current executable provenance, native transaction construction and recovery remain unqualified. The isolated node needed for the browser regression was not running on `127.0.0.1:19234`, so no wallet prompt was opened.
- **UNSUPPORTED:** BTC OmniLock, JoyID subkey and other Bitcoin signer profiles remain outside the candidate policy.
- **PREPARED:** [BRANT_P1_4_TRIAL_CHECKLIST.md](BRANT_P1_4_TRIAL_CHECKLIST.md) defines a PM review checklist. It does not authorize invitations or public signing.
- **VERIFIED (fresh isolated native run):** The retained CKB 0.210.0 binary and P1.3-B `durable-omni` executable set recreated a disposable chain and completed mixed OmniLock/secp settlement, OmniLock Buy, Sell, exact-code republication and withdrawal. Evidence is under `labs/trade-v2-token/gate2/evidence/native-1797785013174`.
- **VERIFIED (independent recovery preparation):** A fresh collector scanned 24 canonical blocks and prepared a standard-secp eight-token withdrawal review from live funding and custody state. The review is under `apps/trade-testnet/evidence/p13c-secp-1797785013174/review.json`. No signature or submission occurred.
- **IMPLEMENTED:** Independent recovery no longer rejects a recreated isolated chain solely because its genesis or executable outpoint differs from the historical P1.3-B fixture. It still requires the pinned OmniLock code hash, exact normal-mode args, a localhost isolated node, a live reviewed executable outpoint and all existing canonical checks.

## P1.2 / TP03 qualification and founder acceptance

The founder accepted engineering checkpoint `e6aa51a` and combined release `1b4c6139cd6cbdce1e0725616c01d74f33d8b138` on 2026-12-12. The isolated browser evidence includes a three-wallet settlement after backend restart with one approval outstanding, a five-wallet settlement with shared history verification, and recovery from a transient HTTP 503. The combined release settled a two-wallet batch with canonical confirmation and fees reconciled. Claude’s four follow-up fixes were integrated for the main baseline. See the [combined release and follow-up qualification](ui-redesign/QUALIFICATION.md#wo-release-01-combined-production-build) and the [TP03 engineering evidence and limitations](ui-redesign/INTEGRATION.md#tp03-closure-qualification).

The following TP03 entries retain the status of each historical run at the time it was recorded.

### TP03-A direct trading reliability

- **VERIFIED:** Two independent disposable browser wallets traded on the cloned registered market. After the node rejected one competing spend, that wallet prepared a fresh quote and approved a second transaction. Both exact transaction hashes settled in the browser journal and were found in their canonical blocks. Each wallet bought one RVK. The first fill cost 17 CKB at height 1054 and the second cost 18 CKB at height 1057. Independent replay of the three custody transitions verified owner balances of 8 and 1 RVK and total custody of 9 RVK.
- **VERIFIED:** The isolated dev browser prepared the initial reviews in 14.59 and 14.60 seconds and the fresh retry in 2.06 seconds. The browser harness's last parallel balance request returned HTTP 429 after both settlements. Independent replay completed that reconciliation. Evidence is in `labs/trade-v2-token/gate2/evidence/native-1795837587863/browser-continuation-1797029383514/tp03-a-canonical.json`. Production timings remain open.
- **PARTIAL (TP03-B):** The existing native proof worker generates one batch Buy witness from a verified custody snapshot for 2–16 distinct owners. A focused test verified the old and successor roots and duplicate-owner rejection. The Brant batch builder constructed a frozen two-buyer review and assembled independently signed wallet witnesses, rejecting missing approvals and modified transaction terms. On the cloned isolated market, the batch committed with a 19 CKB fill and a 20 CKB fill, and each buyer paid a 0.005 CKB fee. Independent replay verified balances of 9 and 2 RVK and 11 RVK in custody. Evidence is in `browser-continuation-1797029383514/tp03-b-builder-result.json` under the retained market directory above. The product coordination and browser approval workflow, cancellation and incomplete approval recovery remain open.
- **PARTIAL (TP03-C):** A warmed local production build measured 11 read-only Pudge requests with a revalidated funding hint. Cached market display was 9 ms p50 and 15 ms p95. Unsigned executable quote preparation was 960 ms p50 and 1,400 ms p95. One empty-cache start took 22.44 s to display the market and 51.40 s to report readiness. RPC verification remains the dominant warm quote cost. Raw samples are under `%LOCALAPPDATA%/Brant-TP03/production-1797029892650`. Browser batch settlement, larger cohorts, and production approval, settlement and confirmation timings remain open.

### Connector and registered-market browser run

- **VERIFIED (three-participant production coordination):** A subsequent API-driven batch on the same production process and isolated chain settled three independent fixture signatures in transaction `0x5275309887c3e26abbaaa8efa25a217f9da713cf0af74907890f288e47b56f8e`. The fills cost 19, 20 and 21 CKB and paid 333,334, 333,333 and 333,333 shannons, totaling 0.01 CKB. Mining and canonical settlement took 549 ms, and the application's canonical status check took 29 ms. See `batch-api-cohort-3.json` in the local closure evidence directory.

- **VERIFIED (TP03-B production coordination):** A local Next.js production build connected to the retained isolated CKB fixture. Its batch endpoint refused submission with one signature, cleared the approval on participant cancellation, and refused the old approval after the participant order changed. Two fresh disposable signatures settled transaction `0xe0c3e74e2b9fcd18cf3b938635bc0f251d40d1ab6b6c7b2ae7b571e7e1eabcda` in canonical block `0xcb20f525648aac7e49b45fb3040333b3556df1955681bfb640a84166e0d10001`. The two one-token fills cost 17 and 18 CKB, with 0.005 CKB in fees per buyer. Independent CLI replay verified both owner proofs and conserved all 9 custody tokens. The production browser run confirmed both wallet connections but could not create a batch because the fixture server lacked the required funding-reservations origin. Browser settlement, browser journal reconciliation, restart recovery and larger cohorts remain open.
- **VERIFIED (TP03-C isolated production measurements):** Two frozen reviews took 196 ms and 149 ms. Two disposable wallet approvals took 2.60 s in total through the API harness. Submission took 165 ms, isolated mining and settlement took 817 ms, and canonical status verification took 31 ms. Eleven warm display requests measured 13 ms p50 and 27 ms p95. The initial request in that series took 159 ms against an already running process. Three concurrent balance requests succeeded before and after settlement. After settlement they returned the expected balances of 0, 1 and 8 in 379–420 ms, with no 429. The abuse-limit regression passed. The readiness endpoint returned a ready authenticated checkpoint. A new cold-start series and browser approval and confirmation timing remain open. Evidence is under `%LOCALAPPDATA%/Brant-TP03/closure-evidence`.

- **PARTIAL (TP03-B product integration):** The opt-in batch panel creates a durable review for 2–16 buyers. Each browser rebuilds the frozen transaction from live cells and verifies its wallet terms before signing. In the isolated browser run, two wallets joined one review, the first wallet signed, and submission remained disabled while the second approval was outstanding. A development-server restart disrupted the wallet fixture reconnect and no integrated batch commitment was recorded. The evidence is in `labs/trade-v2-token/gate2/evidence/native-1795837587863/browser-continuation-1797032409872/tp03-batch-browser.json`.
- **PARTIAL (TP03-C follow-up):** That development run measured 48.98 s and 7.89 s for market display and 6.57 s until both batch reviews were visible. The first wallet took about 462 ms from signer entry until the approval appeared in the app. Settlement, confirmation, larger cohorts and new production measurements remain open. Balance verification now waits briefly for existing proof capacity while retaining the rate limit, and market pages start checkpoint synchronization before wallet connection. The proof security regression passed. Post-settlement 429 behavior and startup gains still need measurement.

- **VERIFIED:** The browser bundle included Lit's Node React wrapper. The connector had no client or React event binding, even as the disposable signer emitted a connection event. Webpack now resolves Lit's browser wrapper for the browser bundle. Both disposable wallets then reached quote review on the retained registered market at `/market/[id]`, using a cloned isolated chain and catalog. TypeScript passed. The normal dev script now uses the same Webpack configuration as the production build.
- **VERIFIED:** The two browser reviews became ready in 19.79 s each in the isolated dev server. Both attempted direct submission. One canonical fill was recorded in the browser settlement journal and the node rejected the competing transaction under its replacement-fee rule. A stale review was refused after the curve changed. The queued follow-up timed out waiting for a fresh enabled Buy. Browser batching, partial approval and cancellation, larger browser cohorts, and separate end-to-end latency measurements remain open. Logs and receipts are under `labs/trade-v2-token/gate2/evidence/native-1795837587863/browser-continuation-1797028599773`.

### Native batching and browser qualification

- **VERIFIED:** Fresh isolated runs filled cohorts of 2, 5, 10, 25 and 50 distinct funded buyer locks in 1, 1, 1, 2 and 4 committed batch transactions, respectively. The 50-buyer run used batches of 16, 16, 16 and 2. Each buyer signed once with a disposable fixture key. The runner checked token conservation in every cohort. After the 50-buyer run and its subsequent order and withdrawal checks, 1,940 tokens remained in inventory, 59 in custody and one in an external token Cell. Evidence is retained under `labs/trade-v2-token/gate2/evidence/` in `native-1797025886500`, `native-1797025934050`, `native-1797025965643`, `native-1797025999142` and `native-1797025647981`.
- **DERIVED:** Batching has the strongest measured native throughput. The fixture charged 0.01 CKB per batch, assigned to the first buyer, and required a funded Cell and a distinct signature for every buyer. Browser approval latency, cancellation before a batch is signed, recovery of a partially approved batch, and fairness of fee allocation remain open. Direct submission remains the verified fallback. The review queue has no measured fill or waiting-time result.
- **VERIFIED:** The current isolated browser harness reached Launch. The wallet dialog stayed hidden on the first attempt. Injecting the disposable signer through the connector on retry did not reach the connected-wallet state. Both attempts stopped before market publication. Browser execution, queue comparison and browser load qualification remain open. See `native-1797024509137` and `native-1797025278495`.
- **VERIFIED:** Funding hints are scoped to the configured genesis and revalidated with a live Cell read. The funding regression verifies one live read for an eligible same-chain hint and rejection of a cross-chain hint on the fast path. Incremental recovery uses bounded groups of four to verify independent successor rows concurrently, preserving canonical order and checks. The collector regression passed with stale-anchor rejection. No new end-to-end latency figures are available for these changes.

### Continued qualification

- **VERIFIED:** A quote POST returned HTTP 503 even after the readiness endpoint reported ready. The POST previously depended on process-local readiness as a prerequisite to accessing verified state. It now joins the bounded checkpoint recovery directly and verifies canonical custody and market state before preparing the proof. The readiness endpoint continues to synchronize in the background. Authentication, live input checks, proof-root checks, exact quote review and wallet validation remain enforced.
- **VERIFIED:** Five Pudge market reads with fresh processes and empty caches measured 27.81 s p50 and 41.04 s p95. That path still walks both canonical lineages. Warm executable reviews through the local HTTP app measured 2.98 s p50 and 3.90 s p95 across 12 samples without a funding hint. Cached market responses measured 22 ms p50 and 191 ms p95. A separate 11-sample run with a revalidated funding hint measured 1.22 s p50 and 3.45 s p95 for executable reviews. Native proof computation took about 1 ms in the warm traces, with most time spent on live RPC checks and, without a hint, funding discovery. The uncached executable-quote percentiles and hosted timings are unqualified. Evidence is retained under `%LOCALAPPDATA%/Brant-TP03/1797022269497`.
- **VERIFIED (browser blocker):** Two independent Chrome contexts reached the isolated app, but the legacy native browser fixture targeted the retired `/v2` route and received HTTP 404 before connecting the wallets. The two-wallet result below remains native review and journal evidence. The browser journey and 5, 10, 25 and 50 user qualification remain open.
- **DERIVED (execution choice):** A market-scoped queue for short review turns is the smallest candidate to reduce competing spends while retaining separate exact wallet approvals and existing recovery. It serializes confirmed trades and needs explicit timeout and cancellation behavior. Successor chaining can overlap block waits, with a dependency on parent visibility and safe cancellation after parent failure. Retained native batching committed up to 16 buyer updates per transaction with one signature per buyer and shared singleton overhead. Product batching adds coordination latency and must handle partial approval and abandoned batches. Independently authorized orders can decouple approval from settlement, with funded capacity, expiry, cancellation and recovery requirements. The next experiment is a two-wallet race on the current shared-market browser harness with queue and fallback paths, followed by 5 and 10 users before moving to 25 and 50.

- **VERIFIED (read-only Pudge samples):** The market benchmark reported 81,897 ms cold, 1,287 ms warm and 1,420 ms for two concurrent reads before the change. After independent market and custody recovery were started concurrently, one completed run reported 34,357 ms cold, 1,047 ms warm and 1,097 ms for two concurrent reads. The respective RPC counts stayed at 203, 2 and 2. Another run stopped at a Pudge dependency-read timeout. These single samples leave percentile latency and the size of the improvement unqualified. Both completed market runs reached HTTP 503 at quote proof because the direct benchmark starts the trade POST before registered-market readiness.
- **VERIFIED (isolated native chain):** Two disposable wallets funded separate competing buys from the same four market and custody inputs. Both candidates passed signed VM estimation. At 17 CKB, the pool accepted one and rejected the other for its replacement-fee rule. The accepted attempt was pending before mining and verified as committed afterward. The rejected attempt failed canonical reconciliation, and preparing again at the old 17 CKB amount failed the exact-quote check. A fresh 18 CKB review committed. Canonical recovery verified 1,991 inventory plus 9 in custody, with owner entitlements of 8 and 1 RVK. The test exercised app review and journal functions with a local proof adapter. The browser journey and cold/warm quote p50 and p95 remain open. Raw evidence is retained under `labs/trade-v2-token/gate2/evidence/native-1797018977513`.

## P1.1 / WO2 independent public exit — PASS (2026-12-11)

- **VERIFIED (CKB Pudge):** With the local Brant backend stopped, the owner signed the standalone review in UTXO Global and separately approved submission. Local verification matched the reviewed transaction and preserved the TMS1 witness. Signed VM validation returned 2,130,480 cycles. The exact approved transaction `0x48bb81baabc25d61dc4a85c0b9fd67154536f973a7dbdf0f6ec39a1408e5eb5f` committed at height 23,355,038 in canonical block `0xc767470a0f472c56f7a2ff1e727f8207d1232a41b5d8c9b230fe55717687485a`.
- **VERIFIED (independent replay):** The standalone CLI replayed 14 custody-history transactions from the registered initialization using public Pudge node and indexer RPC and the local native verifier. The live output at index 2 held 3 RVK under the owner's standard CKB lock. Shared custody decreased from 10 to 7 RVK, matching the reconstructed total entitlement. The owner's entitlement fell from 3 to 0 RVK, and replay produced no further withdrawal template. The replayed ownership root matched the live successor at index 0.
- The qualification covers one registered RVK market and one standard-lock UTXO Global owner on Pudge. It depended on the public RPC and indexer, the pinned deployment, and the native replay verifier. The signed review, raw canonical receipt and full block, RPC traces, replay bundles, and reconciliation summary are retained locally under `%LOCALAPPDATA%/Brant-WO2/20261211-200532`. TP03 awaits separate authorization.

## Product direction update — 2026-12-11

The founder-approved [root direction lock](../BRANT_DIRECTION_LOCK.md), [milestones](BRANT_MILESTONES.md) and [active task](NEXT_CODEX_TASK.md) supersede every earlier recommendation or next-action statement below. Phase 1 is open; WO2 is the immediate scoped task, TP03 queued. No qualification rerun, implementation, deployment, funding or market-demand proof is implied by this documentation update. The remaining text is retained as historical evidence, including limitations and failed attempts.


## Repository consolidation — 2026-12-09

- **VERIFIED (repository):** All local branch tips and the two recorded detached worktree commits were already reachable from `main`. The three commits on the remote-only price-chart and Activity branch predate the current Trade and Activity implementations and remain on that branch.
- **VERIFIED (Railway settings, read-only):** The production service for `Ticoworld/brant` on `main` displayed **Auto deploy is disabled** before push.
- **VERIFIED (retained records):** The added browser and native CKB reports record earlier isolated runs. The baseline, TP01 and TP02 documents define their scope. The historical WO4 lifecycle report records both failed attempts and an extended successful fixture run. The full WO4 scenario matrix remains unqualified in that record. No qualification was rerun during consolidation.
- **OPEN:** Independent public exit signing and reconciliation, broad external-wallet compatibility, public atomic launch qualification and production security acceptance. The WO04-E1 proof component verifies account and storage proofs against a controller-selected execution root. Canonical Ethereum finality on CKB remains **UNIMPLEMENTED**. WO04 funded-session cross-chain exits remain unestablished.
- Raw traces, checkpoints, signed transaction and wallet evidence, local configuration, generated artifacts and both stashes remain local. The stashed private-node initialization panel is superseded by the current local initialization flow. The canonical CKBM evidence is already retained at `releases/atomic-pudge-rc1/ckbm-canonical-retained.json`.

## WO2A progress — 2026-11-18

- **VERIFIED:** Error 22 came from the custody lock at input 2. The three-owner fixture supplied one update to operation 2, which requires between two and sixteen. A four-owner run produced a valid two-update batch. The normal consumer Buy and Sell use single-owner operations.
- **VERIFIED (isolated CKB):** initialization, Buy, Sell, external withdrawal, and external redemption committed. The withdrawal-only run reconciled 1,988 inventory plus 11 custody plus 1 external xUDT. A separate sell-down run returned all 2,000 units to inventory. The original and new evidence remain local.
- **VERIFIED:** the trade hook rechecks the exact approved market and custody inputs after signing, including when a custody-only transaction moved the custody pair independently. Typecheck, production build, lineage, review and withdrawal layout checks passed.
- **OPEN:** restart recovery, complete single-owner journey in the trader UI, and real UTXO Global approval remain unverified. Local dev server returned HTTP 200.

## WO1B progress — 2026-11-18

- **VERIFIED:** Windows restart reused authenticated market, manifest and custody snapshots. Configure `ROVEKO_PUDGE_PROOF_CACHE_DIR` and a stable, privately held 32-byte hex `ROVEKO_PUDGE_SNAPSHOT_KEY` outside that directory. Rebuild the browser-proof binary for the snapshot worker. It reuses one verified tree per custody state. Display reads can serve snapshots up to 30 seconds old while reconciling in the background.
- **VERIFIED (read-only Pudge):** first reads after restart took 2.706s for market and 1.525s for proof, each with three HTTP requests. Warm verified reads took 1.992–2.017s for market and 1.326–1.998s for proof. Parallel distinct owners returned balances 7 and 0 against the same root.
- **VERIFIED:** typecheck, build, native proof tests, and pinned-artifact history fixture passed. The fixture uses simulated canonical RPC. A separate isolated CKB run committed initialization and Buy transactions, then failed batch enrollment with input lock validation error 22 before the Sell and withdrawal steps.
- **OPEN:** warm executable-state latency targets, confirmed-transition recovery timing, custody-only and withdrawal recovery on native CKB, live reorg recovery, and successor-only native replay. WO1 remains open.

## WO1 progress — 2026-11-18

- **VERIFIED:** Registered market refreshes share in-flight work and batch canonical anchor and live Cell checks. Owner proofs share a market-wide verified leaf snapshot and match its custody outpoint and bytes against the market read.
- **VERIFIED (read-only public Pudge, Windows Node process):** warm market 3.885s to 1.616s and warm owner proof 3.940s to 1.225s. In-process HTTP requests fell from 20 to 3 and from 19 to 3 respectively. A parallel pair used 3 requests for each read path. Proofs returned balance 7 and the market custody root. Collector subprocess RPC is excluded from the HTTP counts.
- **VERIFIED:** typecheck, production build, native replay and leaf corruption checks, separate and indexed lineage, collector, endpoint security and accounting checks passed. The history integration fixture requires additional native contract artifacts.
- **UNIMPLEMENTED:** native successor-only replay and durable authenticated snapshots. A process restart rebuilds market provenance and replays the custody bundle. Both warm latency targets remain open.

## Authoritative Brant status

- **VERIFIED:** Public Pudge Buy/Sell, two external xUDT withdrawals, and independent chain reconstruction with unsigned withdrawal preparation.
- **OPEN:** Independently signed public server-down exit (WO2), reusable multi-token launch acceptance, remote public alpha, and production security acceptance. The controlled public Pudge alpha is the next product work order.

- **VERIFIED (public Pudge anchors):** the Gate 2 code Cells are outputs `0x0` through `0x4` of `0x573be2deb4bd7cd28679e5f30a194b2774fd674bd4d96844898cc25dcc49897e`; initialization is `0xc37029b982276a7c3e126a5658510fda1cd5f2963caf650b04f397a8484c7d2a`; xUDT type hash is `0xa706188a0d74a200306109a88fd7835b75eff42f35e9983fa0d3c2138e181ddb`.
- **VERIFIED (owner-reported, transaction references checked read-only):** one public wallet-approved Buy and Sell and subsequent recovery were completed. Exact transaction records and raw receipts remain in the protected migration archive. No public transaction was signed or broadcast during Checkpoint 1.
- **VERIFIED (Checkpoint 1, commit `c3049f74faf9908334c8854fb5ace7176a9f9eb2`, pushed to `origin/main`):** CCC opens from navbar and trade card; wallet states are localized and retryable; total Cell capacity is separated from spendable trade funds; quote, fee, funding capacity, and RVK registry identity are displayed with integer-safe validation.
- **VERIFIED (read-only chain accounting):** current market capacity is 391 CKB and the confirmed issuance output is 300 CKB. **DERIVED:** spendable curve liquidity is 91 CKB. Current one-token Buy/Sell quotes are 17/16 CKB; supply is 2,000, curve inventory 1,993, and custody 7.
- **VERIFIED (browser check):** a 100 CKB Buy budget quotes 5 RVK for 95 CKB, with a 0.01 CKB fee, 156.01 CKB minimum input capacity, and 95.01 CKB total required. Fractional Sell input is rejected without rounding. The “Roveko Genesis, RVK” name is off-chain Pudge registry metadata bound to genesis, market script, xUDT type, and initialization transaction; it is not an on-chain name claim.
- **VERIFIED (checks):** TypeScript typecheck, production build, accounting/metadata, curve, local review, live dependency, and desktop/mobile browser checks passed. Screenshots are in `apps/trade-testnet/evidence/checkpoint-1/`.
- **NOT ESTABLISHED:** a real external wallet transaction in this checkpoint, broad wallet compatibility, security audit, production readiness, liquidity, or profitable exchange economics.

## Checkpoint 2 progress — partial

- **VERIFIED (commit `7169e5f`, pushed to `origin/main`):** the proof route accepts only the registered Gate 2 Pudge market; requires same-origin JSON; bounds request bytes, RPC calls, recovery history, execution time, request rate, and concurrency; validates the current custody output, canonical creator transaction, chain anchor, and native proof before returning it. Temporary files are private and removed after use.
- **VERIFIED (recovery):** owner proof history can be cached by market and owner, revalidated against live custody state, and incrementally extended with confirmed indexer successors. A chain-anchor change or conflicting history invalidates the cache; the bounded canonical collector rebuilds it. Native replay still checks the full history. Persistent cache storage is enabled by `ROVEKO_PUDGE_PROOF_CACHE_DIR`; without it, only a small process-local cache is used.
- **VERIFIED (commit `888b0f3`, pushed to `origin/main`):** the registered RVK market snapshot is written atomically to the configured checkpoint directory and reloaded after a separate Node process starts. Before reuse, the service rechecks Pudge genesis, canonical market producer and issuance, all six code dependencies, the previous chain anchor, current live market/custody Cells, script identities, metadata binding, curve totals and quotes, and tip stability. When the saved singleton has successors, only canonical successor lineage is traversed and verified before trade events and current state are appended. Invalid or reorganized anchors fall back to the existing full recovery path.
- **VERIFIED (read-only public Pudge):** an owner proof for the registered public Gate 2 owner returned the 7-token balance and current custody root. No wallet was used and no transaction was signed or broadcast.
- **VERIFIED (measured):** one local public-Pudge run measured 17.7 seconds cold and 8.9 seconds in a separate process with a saved market checkpoint. Earlier samples were 5.1/2.0 seconds and 4.6/6.3 seconds. RPC timing varied substantially, so no stable market-load speedup is established. Owner proof timings were 26.8 seconds for a cold persistent checkpoint, 18.0 seconds after a separate process restart with the saved owner checkpoint, and 5.3 seconds warm in process. The previously recorded owner-proof figure was about 24.4 seconds. Sub-second proofs are not achieved.
- **VERIFIED (checks):** typecheck, production build, indexed market-successor anchor/reorg fixtures, accounting/metadata, bounded collector append/stale-anchor fixture, endpoint request-security checks, and native Buy/Sell proof-transition checks passed.
- **NOT ESTABLISHED:** persistence on a selected production host, trusted reverse-proxy client-IP handling, externally reachable remote proof testing, market-service successor recovery against an actual public trade, live reorganization handling on a changing chain, or sub-second owner proofs. No hosting account or domain was selected or authorized.

The recorded starting timings were cold market 7–13 seconds, warm market about 2.4 seconds, owner proof about 24.4 seconds, and arithmetic quotes 96–141 ms. The new market checkpoint has not established a repeatable speedup, and arithmetic quote latency was not remeasured here.

## Next product work order

Run a controlled public Pudge testnet alpha of Brant. Track independent public server-down exit separately under open WO2.

## Historical Checkpoint 2 recommendation

Complete Checkpoint 2 by validating durable host storage and trusted proxy configuration, remeasuring cold and warm behavior on one controlled environment, testing incremental market recovery after a confirmed successor and reorg/conflict invalidation, and exercising the endpoint from an authorized remote origin under its configured bounds. Then proceed to Checkpoint 3. The current code permits only the existing registered market; reusable multi-market registration belongs to Checkpoint 4.

## Superseded public Pudge snapshot

- **VERIFIED (read-only public RPC):** Pudge genesis is `0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606`. Code hash `0x53277b69232d6856a0de486e3950e20adc8a4ed4c3c909f511ec3f9827c5cb1f` was deployed at `0x1805b0fda22fd144dced70963cb8396d778b6cba2eb7325c81290f615c070dd8:0`. Market initialization transaction is `0x9fadc8cf7bc2b1af4350da6f24c120a770c5394122ecfe7ea92cf80fa7706ddd`.
- **VERIFIED (read-only public RPC, 2026-11-17):** the 8 transaction records in the protected local archive were all returned as committed. `M.verifyDeployment` and `M.recover` confirmed the deployed code and current market. Current market Cell is `0x3fa9dd0155936e0dacc9bf5e57a4785c3d6d66191a7560f1ff5ec6a6b04954f3:0`; recovered state is phase 1, 2 slots, minimum 12,500,000 shannons, goal 25,000,000 shannons, P=25,000,000, B=20,000,000, count=2.
- **VERIFIED (owner-reported public acceptance; transaction commitment checked read-only):** the owner reports one wallet-approved Buy and Sell followed by chain-state recovery. The raw public transaction history and receipts are preserved in `C:\Users\timot\Desktop\2026\CKB\_RovekoMigrationArchive_20261117\external-records\TradePudgeSecrets\wo14-public-transaction-history.json`. The records do not label each trade action, so this migration does not assign individual hashes to Buy or Sell. No transaction was signed, broadcast, or repeated during consolidation.
- **VERIFIED (source/configuration):** `apps/trade-testnet/public/pudge.json` now identifies the confirmed code outpoint and enables its existing reviewed public signing path. This records the deployed contract; it is not a production-readiness claim.
- **UNIMPLEMENTED / NOT ESTABLISHED:** broad external-wallet compatibility, independent public chain acceptance for additional wallets, security audit, production readiness, liquidity, and business viability. Serving application routes does not establish complete UX or public-chain acceptance.

## Superseded active product milestone

The next task is consumer-product integration: automatic public market loading without manual verification; one clear Buy/Sell action with wallet approval and automatic status tracking; real price history and curve charts; consistent, readable trading UI; real Portfolio and Activity screens; and removal of technical/debug interfaces from normal trader workflows. Do not redeploy contracts or repeat completed public transactions during that work.

## Historical protocol research state

The 2026-11-15 product and protocol notes below are retained as historical evidence and must not override the public Pudge checks above. WO04-E1 remains PARTIAL MECHANISM with critical proof remaining; canonical Ethereum consensus/finality on CKB is UNIMPLEMENTED.

---

# Historical current state update — 2026-11-15

## Roveko baseline

- **VERIFIED:** PR #3 merged into `main` at merge commit `74cc12d4002c5459f4240e698dfe1ea9218cc818`. The working baseline for the Pudge owner-acceptance milestone was `af9cbfc070ea2ee74cdfc912ef3ee3d724e1d6bd`; use `main` for ongoing Roveko development.
- **VERIFIED:** the merge contains the latest Roveko UI and protocol implementation. A focused promotion audit is recorded in [MAIN_PROMOTION_AUDIT.md](MAIN_PROMOTION_AUDIT.md); two imported symlink entries need platform-aware handling, and GitHub reported no status checks for PR #3.
- **VERIFIED (private-node browser acceptance):** one disposable owner completed Launch, Discover, buy, sell, Portfolio, and Activity on one isolated `ckb_dev` chain. Launch, buy, and sell committed as real native transactions; Portfolio reconstructed 7 units and Activity recovered the launch/buy/sell hashes and amounts from committed history.
- **VERIFIED (read-only `/v2` recovery):** after the committed buy/sell history, `/v2` recovers current inventory `1993`, internal custody `7`, and owner entitlement `7`, then shows the same values after reload. The check submitted no transaction and left the chain tip unchanged. The summarized result is [trade-recovery.json](../apps/trade-testnet/evidence/v2-trade-recovery-1794764545869/trade-recovery.json); raw receipts, logs, and screenshots remain in the preserved timestamped local evidence directories.
- **VERIFIED (focused checks):** TypeScript typecheck and fixture-gate, local-manifest, transaction-layout, and lineage tests passed after the recovery fix. This is local integration evidence, not a production security audit.
- **AUTHORIZED, NOT YET VERIFIED:** a narrowly scoped owner-operated acceptance may use only official CKB Pudge Testnet, Pudge testnet CKB, and the existing Roveko contract architecture. Every transaction requires individual owner review and approval in the connected browser wallet; signing and broadcast remain separate owner actions. No automatic signing/broadcast, private-key extraction/import, fixture credentials, mainnet transaction, or unattended deployment is authorized.
- **UNVERIFIED:** public Pudge deployment, market identity, transactions, external-wallet flow, independent public-chain verification, liquidity, security review, and production readiness. The public manifest's `code: null` remains no evidence of a deployed market.

## Roveko application status

- **VERIFIED (source tree):** `apps/trade-testnet` contains Discover, Portfolio, Activity, and Launch routes plus private-chain local market discovery and wallet-mediated trading flows. Outside explicit local fixture mode, sample Discover rows remain demo fixtures, not live data.
- **DERIVED (source inspection):** the default app client is configured for public CKB Pudge testnet RPC, and the source includes wallet-mediated transaction signing and submission paths. This describes code behavior, not a verified public deployment or successful public transaction.
- **UNVERIFIED:** current public Pudge code identity and availability; a complete deployment, initialization, trading, withdrawal, and recovery lifecycle on Pudge; external-wallet compatibility; independent public-chain verification; security review; maker commitments; and profitable exchange economics.
- **UNIMPLEMENTED:** independent authentication of public RPC observations and a production-grade validation of the full product workflow. Local mock-RPC, disposable-chain, and protocol-lab results do not close these gaps.
- This authorization does not establish public acceptance, production readiness, liquidity, or business viability. Do not advance dependent stages until each preceding public transaction is canonically confirmed and reconciled.

The notes below preserve protocol-research state. Historical experiment conclusions remain context only and are not evidence that the Roveko public Pudge product workflow has been verified. The active task pointer is [NEXT_CODEX_TASK.md](NEXT_CODEX_TASK.md).

---

# Historical rebuild pointer — 2026-11-01

WO05–WO08 comprehensive native reconstruction is isolated in labs/rebuild on rebuild/wo05-wo08. Read REBUILD_WO05_WO08_STATUS.md, TRADE_CAPABILITY_REGISTRY.md and WO09_READINESS.md for current evidence and limits. Substantial compact/hybrid, clearing, commitment/revocation, launch/quote/economic and DAO proofs are preserved; arbitrary-history authenticated recovery/LO-01 remains unresolved/blocked. Full recovery/readiness is not claimed and no WO09 implementation has begun.

The original WO01–WO04 foundation state below is preserved as historical context. Do not resume WO04 cross-chain implementation under the rebuild mission.

---

# Historical project state — October 30, 2026

## Goal
Find whether native CKB can support a safer, faster, more capital-efficient trading business than available alternatives. Candidate customer jobs: one-off native-asset delivery, and repeated funded-session trading. No customer demand, maker commitments, executable competitive quotes, or profitability have been proven.

## Proven locally in research labs
- WO01: isolated CKB concurrency/mempool behavior with independent cells and dependency chains.
- WO02: native CKB/EVM escrow trades; exposed dangerous leaked preimages and claim/refund races. Do not use as production architecture.
- WO03: six inconsistent exit outcomes in a simplified independently adjudicated two-leg model; 19 contract cases, 103 EVM transaction receipts, 9,565 modeled states. This is **not** a Perun exploit.
- WO04 partial: actual native CKB funded session, 100 alternating signed updates, independent local CKB exit. Foreign-chain exit consistency not established.
- WO04-E1: 12 CKB transactions, 24 isolated-EVM receipts, 30 named defensive/result cases; four terminal outcomes and one reserved during outage. CKB verified real account/storage proofs RELATIVE to a controller-selected EVM execution root. Two CKB reservations shared read-only checkpoint. No foreign finality authentication.

## Central unproven security obligation
CKB must authenticate a sufficiently finalized, canonical external execution state root without trusting whoever submits it, before source storage proofs may authorize actual principal payouts. E1 currently trusts the root chosen by the devnet controller.

## Measured E1 cycle economics
- Direct proof settlement averaged ~442,403.5 CKB-VM cycles per trade.
- Shared read-only checkpoint consumption averaged ~49,594 cycles each.
- One checkpoint publication cost ~2,064,388 cycles.
- For two settlements, shared path totaled ~2,163,576 cycles vs ~884,807 direct proxy. Batching is not already cheaper at N=2; rough modeled cycle crossover ~6 with exclusions.
- Fixed fixture fees did not fall merely because cycles fell. Real proof, retention, and maker economics unmeasured.

## Next experiment (WO04-E2 candidate)
1. Reconstruct and compile E1 from this repository; verify results and explicitly label lack of consensus verification.
2. Compare actual ways to authenticate a finalized EVM execution root on CKB (correct light-client updates, succinct proof of same predicate, or security-explicit optimistic protocol) with executable measurements.
3. Wire an authenticated root into E1's existing payout/refund verifier, with incorrect-chain, stale, malformed, unfinalized proof cases.
4. Independently consider Ethereum zero-slot non-inclusion refund after immutable deadline to remove customer EVM `open` transaction. This is **NOT IMPLEMENTED**.
5. Compare independent direct proofs with shared checkpoint cost and recovery, not just CKB cycles.

No need to rerun WO01–WO04 historical experiments unless one targeted regression is necessary.
