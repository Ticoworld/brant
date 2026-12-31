# Brant P2.4 deployment review

The Pudge preparation runtime is separate from the isolated runner and the existing JQT app. It requires canonical published code outpoints, Pudge script and data pins, an exact HTTPS preview origin and an absolute SQLite journal path. Pudge wallet approval and submission remain closed in this preparation build. The original [publication package](BRANT_P2_4_PUBLICATION_PACKAGE.md) records binaries, contract hashes and acceptance scope.

The production Next build and the isolated exchange browser gate passed. The browser and native receipts are in `brant-phase2-curve-X6q0cA`. The Pudge runtime rejected the unpublished draft. The manifest finalizer rejected the unrelated canonically committed JQT deployment and produced no runtime manifest.

## Owner-controlled addresses and funding

Both the proposed **deployer** and **Brant platform fee beneficiary** use the same standard secp256k1 Pudge address in this candidate:

```text
ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqfkauuw6p3sp7s0x4l37dst397ywmzuf7gzldwps
```

Lock hash `0xc47b33f79bb3439876bf5be3af7d790eca8ae73779346297b5290ad73e4436ca`. This is the documented previous owner-approved P1.3 deployer. Current control depends on continued access to that same signing account. No new proof of possession was requested. The beneficiary is compiled into three fee-enabled scripts. Choosing a separate fee wallet requires rebuilding, recording new digests and reviewing that address before publication.

At Pudge tip `0x167aa07`, the wallet had **6,904.43077759 CKB** across three live, empty-data, untyped cells. Node minimum fee was **1,000 shannons/kB**. The official faucet lists **300,000 CKB per address per calendar month**. Its address-filtered public history showed three December claims totalling **120,000 CKB**. The inferred remaining December allowance is **180,000 CKB**, subject to faucet availability and server-side eligibility at the time of claim. No claim was submitted. [Official Pudge faucet](https://faucet.nervos.org/)

| Scenario | Capacity and fee at observed rate | Additional funding from observed balance |
| --- | ---: | ---: |
| Full 12-code publication with standard-secp change | 231,657.00232631 CKB | 224,752.57154872 CKB |
| Full publication, zero-purchase launch and two platform shards through the registration builder | 233,113.00235595 CKB | 226,208.57157836 CKB |
| Seven fee-enabled code outputs with standard-secp change, for scope comparison | 129,768.00130502 CKB | 122,863.57052743 CKB |

The full launch scenario retains one 61 CKB change cell across the sequence. It adds 1,054 CKB for the four launch cells and 402 CKB for a secp registration and two 106 CKB platform shards. Launch and registration fee components use isolated measured sizes at 1,000 shannons/kB. All rows are funding estimates with the measured three-input publication shape. Recalculate the signed-size minimum after actual new funding and change selection. Even the inferred December allowance leaves **44,752.57154872 CKB** of the full publication shortfall. The seven-output subset by itself does not meet this runtime's full-profile manifest requirements.

## Exact sequence for review

1. Confirm the displayed account matches the owner's wallet, choose the fee beneficiary and fund the gap through approved testnet sources. Recheck pending spends, reservations and live outpoints. Current inputs are insufficient, so an executable unsigned publication and its final hash are pending.
2. Build one standard-secp publication with code outputs 0–11 in the [draft manifest](BRANT_P2_4_DRAFT_MANIFEST.json) order. Outputs 0–6 are collector, registration, fee order, fee vault, fee curve market, fee custody and fee initializer. Outputs 7–11 are fee-free order, vault, curve market, custody and initializer. Output 12 returns reusable capacity under the same deployer lock. Review exact serialized bytes, inputs, fee, output capacities and hash before requesting approval. A split publication needs a different output map.
3. After the owner approves and the publication commits, run `node --experimental-strip-types apps/trade-testnet/scripts/finalize-p24-manifest.mjs DRAFT COMMITTED_TX_HASH OUTPUT`. It checks canonical inclusion, output indices, lock identities, exact occupied capacities, binary hashes and live dependencies. The resulting manifest is for `BRANT_P24_MANIFEST`. The draft is rejected by the runtime.
4. Complete and reconcile separate approvals for the platform register/two shards, fractional launch, and independent community registration. Platform and market funding may use the confirmed publication change. Each spend requires a new live review. Seed maker liquidity only after the asset or custody withdrawal is confirmed. Run the UTXO Global, JoyID and MetaMask acceptance matrix in the package, including Ulegend's failure and recovery cases below.
5. Stage a separate Railway service manually with `BRANT_P24_PUDGE=1`, `BRANT_P24_ORIGIN` set to its exact HTTPS origin, `BRANT_P24_MANIFEST`, `BRANT_P24_JOURNAL=/data/phase2/exchange.sqlite`, a pinned native prover in `BRANT_P23_SMT_TOOL`, and the existing instrumentation's separate `BRANT_LAUNCH_SQLITE_PATH`. Start Next on the Railway port and use a single replica. Test a restart and restore using fixture data. A separately reviewed submission-enabled release and real-wallet acceptance remain deployment gates for write access.

### Ulegend transaction-status acceptance

Force wallet rejection, wallet error before signature, and HTTP interruption after wallet approval as separate cases. Record the exact hash once known and make it copyable even during an uncertain submission. When an acknowledgement is missing, show **submission unconfirmed**, keep reservations and reconcile from the hash across reload, account switch and service restart. The browser must avoid duplicate signatures and clear stale progress on a canonical decision. Reconcile spendable and total CKB, token custody, token withdrawal and network fees independently. Confirm the P1.4 Buy receipt again when comparing outcomes. Keep local fixes on `codex/brant-p1.4-ulegend`.

## Railway and data preservation

Keep P1.4 running on `brant-jqt-web` and the new Phase 2 service on a different origin, volume and journal. The new account last showed **$4.88 in Trial credit**, **28 days**, 2 vCPU and 1 GB RAM, with JQT on one replica and a 500 MB volume at `/data`. A paid Hobby plan is listed at **$5/month including $5 of usage**, with overage billed on actual workspace usage. At listed usage rates, a Phase 2 process averaging 0.25 GB RAM, 0.05 vCPU and 0.5 GB of used volume for 30 days would cost about **$3.575 in resources** before egress, backups and the existing JQT service. This is an illustration, not a measured average or bill. For a firm budget, meter both services through a representative week. [Railway pricing](https://docs.railway.com/pricing/plans) · [Volume reference](https://docs.railway.com/volumes/reference)

**Verified local backup.** SQLite's online backup API copied the local JQT database to `%LOCALAPPDATA%/Brant-P2.4/jqt-local-20261231T190624Z.sqlite`. Read-only integrity check returned `ok`. The 94,208-byte copy contains one atomic delivery and one funding row. SHA-256 `6f2eb4cdb53e955f8f793c50a5dbed6015586b2d852f12c850ee9629126406c3`. This verifies the local copy's integrity. Its parity with Railway is unverified.

**Hosted backup blocked.** Authenticated CLI linked to `brant-pudge-preview`. Both direct SSH and volume-file access failed because no SSH key is registered for this workspace. A one-time owner-authorized access path is needed to create an online SQLite backup of the live database. Verify a restored copy, compare rows and associated media, and keep an encrypted off-platform copy.

**Old volume comparison pending.** Railway reported the old production service offline and its volume scheduled for deletion on **January 19, 2027**. Provider file access requires an active attached deployment. Arrange separate owner-approved preservation or provider support before that date. Compare the two recovered databases by durable market/review IDs and exact transaction hashes, then check referenced assets. No evidence currently establishes whether the old volume contains unique records. Neither volume was retired or deleted. [Railway volume file access](https://docs.railway.com/cli/volume) · [Offline volume preservation](https://station.railway.com/questions/preserve-an-expired-trial-sqlite-volume-ea8b801d)
