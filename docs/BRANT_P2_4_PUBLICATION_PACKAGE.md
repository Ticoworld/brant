# Brant P2.4 publication package

**Owner review only.** Baseline `24d99c4`, branch `codex/brant-phase-2`. The [draft manifest](BRANT_P2_4_DRAFT_MANIFEST.json) records observed Pudge dependencies and reproducible release candidates. Publication and deployment are pending separately approved actions.

## Network, artifacts and funding

Read-only Pudge RPC verified the standard secp dep group and both members, OmniLock flags-`0x00` executable identity, all five JoyID dependencies, and canonical sUDT and xUDT executables against exact script and data hashes. The manifest records their live outpoints and chain tip. Plain xUDT launch uses the pinned data1 byte identity. The equivalent canonical type identity and plain sUDT are supported for existing-token markets. Reject extensions and recheck liveness at every transaction review.

Two fresh builds produced byte-identical artifacts for all twelve outputs. The launch build uses the public JoyID candidate profile. The provisional platform beneficiary is the known P1.3 public deployer, pending owner confirmation. Changing it changes the fee-enabled code hashes. The reproducible binaries remain in local build directory `brant-p24-build.qEFTM4`. Compiler Ubuntu Clang 18.1.3, LLD 22.1.8, Node 24.10.0, and the repository's pinned CKB C stdlib. The public executable identities still require acceptance before public use.

The previous Pudge deployer had **6,904.43077759 CKB** in three canonically live, untyped empty-data standard-secp cells at the observed tip. Recheck funding maturity, pending spends, and the application's reservations before preparing an actual review. The account and beneficiary are proposals for owner approval.

| Scope | Code capacity | Three-input fee at 1,000 shannons/kB | Funding shortfall including 61 CKB change |
| --- | ---: | ---: | ---: |
| Seven fee-enabled preview outputs | 129,707 CKB | 0.00130502 CKB | 122,863.57052743 CKB |
| All twelve outputs including fee-free profiles | 231,596 CKB | 0.00232631 CKB | 224,752.57154872 CKB |

Fees are serialized standard-secp scenarios at the observed node minimum. The three-input cases size the current funding set even though it cannot fund either proposal. Additional inputs, separate publication batches or higher fee rates change the totals. The twelve-output three-input fee at 20,000 shannons/kB is 0.04652620 CKB. Code capacity remains locked while those outpoints are needed by live markets and exits.

The initial collector-enabled market needs **1,054 CKB** for four outputs with zero creator purchase. The no-collector curve layout requires **1,050 CKB**. A standard-secp creator also needs 61 CKB for reusable change and the exact network fee. An initial purchase additionally requires the reviewed curve consideration and any eligible fee. A compact ask uses **156 CKB** plus its tokens. A compact bid uses **156 CKB plus bid principal**. A flat vault uses **155 CKB plus unspent bid principal and funded ask inventory**. Keep a separate wallet-owned token change cell when inventory requires one. Plain token capacity is 142 CKB for standard secp and 144 CKB for the qualified 22-byte wallet args. Platform shards use **106 CKB each**. A community registration uses **190 CKB** for secp or **192 CKB** for the tested OmniLock/JoyID footprint, plus 106 CKB per funded shard. Two platform shards start at 212 CKB, and a JoyID community registration with two shards starts at 404 CKB. These are scenario components, with each wallet funding its own outputs and fees.

Signed fee sizing was replayed against a prior canonically committed real JoyID P1.3 Buy. Witness index 4 held a 456-byte lock payload. Its 2,893-byte transaction required 2,897 shannons at 1,000 shannons/kB. A same-length template matched the signed estimate exactly. Reserving 969 bytes gave 3,410 shannons for that same layout. The P2.3 isolated fixture used 348 bytes. Neither sample establishes the size of a new wallet's approval. Capture the wallet's returned witness, verify untouched settlement and proof witnesses, and refuse submission if the signed size exceeds the reviewed fee.

## Publication sequence

1. Approve the funding wallet, platform beneficiary, code scope and hosting budget. Make a separate no-write Pudge runtime candidate. `24d99c4` deliberately gates the exchange route, manifest and RPC to isolated CKB. Pudge needs a distinct fail-closed profile for HTTPS RPC, live Pudge wallet and asset pins, durable journal configuration and exact-origin review and submission. Keep this preparation manifest unusable by the runtime.
2. After funding and scoped owner approval, prepare the unsigned code transaction from live funding. Show published binary digests, occupied capacity, fees, change and exact hash to the owner. Mine and reconcile canonical inclusion, live dependencies and code hashes before building any dependent transaction. The draft output indices assume one transaction with the listed output order. An alternative split requires updated indices.
3. Fund multiple independent platform shards and a community registration and its shards with separate reviews. Each depends on its own chosen funding and confirmed code where required. The deployer's post-publication change is unavailable until its publication confirms. The community registration identity depends on the selected anchor and output position.
4. Launch one small fractional market with no creator purchase. Its issuer identity and Type IDs depend on the exact launch anchor, and its dependency outpoints depend on the code publication. Confirm the four state outputs and recover canonical history. Import an independently issued canonical plain asset only after verifying issuance history and actual wallet balances.
5. Prepare bounded real-wallet acceptance trades using refreshed live outputs. The first buy/sell, withdrawal, funded order publication, vault publication or replacement, sweep, collector claim and independent exit depend on prior committed state. Referrals also require the exact live registration and eligible shards. Their final inputs and hashes are pending. Confirm and reconcile every step before preparing the next one. Preserve code needed for recovery.
6. After acceptance, approve a separate manual app deployment with its own volume and public origin. Recheck the artifact digest and launch a small allowlisted trial. Retain a rollback image and never roll a live journal back to a stale database without canonical reconciliation.

## Railway

The in-app browser verified the new **Chevta's Projects** Trial workspace. It showed **28 days or $4.88 remaining**, approximately **$0.12** in current project cost, and Trial allowances displayed as **1 GB RAM, 2 vCPU and 1 GB disk**. The active P1.4 service `brant-jqt-web` was online in EU West at one replica, with a **500 MB volume mounted at `/data`**. Deployment `fd13dc93-36b1-4ef1-a57d-121d8f771988` was active and successful via CLI. Its service showed **Connect Repo**, so there is no GitHub source attached to trigger deployment from this push. [Usage](https://railway.com/workspace/usage) · [Active deployment](https://railway.com/project/17a9a200-ab39-4483-83be-961ab88e94c8/service/08aab330-7da4-4c0b-a58c-32afc910b521?environmentId=e6c69f7f-50ad-4170-a091-b3d2414c272a&id=fd13dc93-36b1-4ef1-a57d-121d8f771988)

Keep P1.4 on its own service and volume. Before further changes, produce a consistent SQLite backup of the active P1.4 journal and metadata using the SQLite backup API, retain an encrypted off-platform copy and verify a restore. Compare any retained legacy data to the new volume before declaring migration complete. The former workspace is offline and Railway schedules its old `/data/brant` volume for deletion **January 19, 2027**. If that volume contains unique data, the owner should arrange preservation before the deadline. No workspace billing, backup or deployment changes were made during the audit.

Use a separate P2.4 service, origin and persistent SQLite volume with one writer, an owner-approved paid runway, serverless disabled during acceptance, explicit readiness and an independently configured archive/indexer for canonical replay. Trial credits are a useful temporary resource. They give no durability guarantee. Before increasing availability, move to a supported transactional database rather than sharing SQLite across replicas. Test restart with a signed attempt awaiting submission and restore from backup without replaying a completed operation. [Railway volumes](https://docs.railway.com/volumes/reference) · [Railway backups](https://docs.railway.com/volumes/backups)

## Ulegend and real-wallet acceptance

Read-only canonical replay independently found Ulegend's first Buy in block **23,566,644**. It added **2 JQT**, charged **44 CKB gross and 0.01 CKB network fee**, and matches the incident already recorded on the local P1.4 branch. The later history recorded in that branch nets to zero JQT, but the original browser journal and rejection callback remain unavailable. Preserve `codex/brant-p1.4-ulegend` at `a3ce9cc`. [Canonical Buy](https://pudge.explorer.nervos.org/transaction/0xf467f58cbe73716a0b4f9c01666d6e36fb3db4b8eca561b748146f3cbad25ec1)

For each of UTXO Global standard secp, JoyID main key and MetaMask OmniLock flags `0x00`, record wallet and extension build, exact selected account and genesis, dependency list, input group, actual signed bytes and fee, wallet error or approval, canonical block receipt and before/after balances. Use independent approved test wallets. Run launch, fractional buy and sell, custody withdrawal, standalone post and partial/full fills, two-level Maker Vault sweep, replacement and exit, a referred fill, a fallback while community shards are unavailable, and a merged fee claim. Repeat exits with the app stopped. Prove refused approval versus unknown submission independently. Reject stale outpoints before a fresh signature. Reject JoyID SubKeys and unsupported OmniLock flags, and block any UTXO Global dependency mutation.

Inject an RPC timeout immediately after each wallet returns an approval in the controlled acceptance harness. The review must show the exact hash, copy and status actions, and a distinct awaiting-confirmation state. Reload, restart and switch accounts, then check canonical inclusion or competing spend before unlocking funds. Preserve a detectable wallet rejection separately from ambiguous submission. Reconcile spendable and total CKB, custody entitlement, withdrawn token cells, recipient fees and all occupied capacity before clearing progress. The legacy branch's local wording improvements remain available for separate P1.4 review.

## Historical claims recovery regression

The failed journey targeted a retired backed-claims workspace. The accepted baseline's root already served token markets. The restored test recovers the same authentic claims state in the browser after reload, checks exact owner records and root, and rejects withheld canonical history through a read-only adapter to isolated CKB. Existing economic, wrong-network, conflicting review, two-signer assignment, and redemption assertions remain active. The current app's connector still has a separate render assertion. The completed run used a production fixture build to avoid Next development asset truncation.

**Verified.** `WO10_BROWSER_NATIVE_PASS` completed in `apps/trade-testnet/evidence/browser-native-1798742785636`. The retained results include `claims-browser-canonical-recovery.json`, `browser-result.json`, and canonical closure `0x5e43d11761d371890b4a747d7f21a4e4a7293b9b366a281f317b1581943ed646`. The recovered path is a historical claims fixture. P2.3's exchange recovery remains covered by its separate end-to-end suite.

## Reproduction

```bash
lab=labs/trade-v2-token/phase2
export BRANT_FEE_PLATFORM_LOCK_HASH=0xc47b33f79bb3439876bf5be3af7d790eca8ae73779346297b5290ad73e4436ca
export BRANT_PHASE2_PUDGE_JOYID=1
# Set RUN to a fresh directory and LLD_BIN to the pinned executable.
for run in a b; do
  bash "$lab/build-funded-order.sh" "$RUN/$run/books"
  BRANT_PHASE22_LAUNCH_FEE_PINS="$RUN/$run/books" bash "$lab/build-candidate.sh" "$RUN/$run/collector"
  bash "$lab/build-candidate.sh" "$RUN/$run/fallback"
done
node --experimental-strip-types apps/trade-testnet/scripts/prepare-p24-readonly.mjs "$RUN/pudge-read.json"
node --experimental-strip-types apps/trade-testnet/scripts/prepare-p24-manifest.mjs "$RUN" "$RUN/pudge-read.json" "$RUN/draft.json"

cd apps/trade-testnet
NEXT_PUBLIC_LOCAL_FIXTURE=1 npm run build
BRANT_CLAIMS_PRODUCTION_BUILD=1 CHROMIUM_PATH=/path/to/chromium npm run test:native
```
