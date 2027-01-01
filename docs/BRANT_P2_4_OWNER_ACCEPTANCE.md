# Brant P2.4 owner seeding and wallet acceptance

The twelve Phase 2 contracts were confirmed in Pudge block 23,571,636. Publication hash is `0x3554dbee576113943caa0cb0938cf3b2bcedb973112c60dc068a117660364dcb`. The runtime manifest must come from the canonical publication and pass all pinned script and cell checks.

## Owner setup

Use [the local signing page](http://127.0.0.1:3167/) in the browser with UTXO Global on **Nervos Testnet**, using the funded account ending `7gzldwps`. Review each transaction separately. The local page verifies the returned signature and submits the reviewed transaction. Refresh once the page shows the hash. It opens the next signing review only after canonical confirmation.

1. Register the platform beneficiary and create two refundable collector shards.
2. Launch Orchard (`ORCH`), a fixed supply of 1,000,000 tokens with eight decimals and a linear 10,000 CKB full-sale value. The initial launch holds the required cells and no purchase reserve.
3. Issue 100,000 Brant Preview Token (`BPT`), a plain eight-decimal xUDT. The deploying wallet retains its mint authority.
4. Fund the fee-enabled BPT Maker Vault with three asks and one bid. Verify live depth before real-wallet acceptance.

If the page reports an uncertain result, keep the hash and refresh for reconciliation. A repeat signature is unnecessary while a transaction is awaiting a chain receipt.

The review server uses a separate local SQLite file. To re-create its browser assets from this checkout, bundle `exit-signer/p24-seed.ts` from `apps/trade-testnet` with `npx --yes esbuild@0.25.12 exit-signer/p24-seed.ts --bundle --platform=browser --outfile=<review-dir>/signer.js` and copy `exit-signer/p24-seed.html` into that directory as `index.html`. Start `node --experimental-strip-types scripts/serve-p24-seed.mjs <review-dir> <verified-manifest>` from the same application directory. Keep the existing local review directory when restarting.

## Hosted acceptance

Open the [Phase 2 preview](https://brant-phase2-web-production.up.railway.app/exchange). Use separate Pudge wallets for UTXO Global standard secp, JoyID main key, and MetaMask with OmniLock flags `0x00`. Record the wallet, reviewed amounts, transaction hash, block, and before/after spendable and token balances for every signed operation.

1. **UTXO Global.** Select ORCH, reject one approval, then buy and sell fractional quantities using fragmented CKB inputs. Verify fee, remaining inventory and balances after confirmation. Refresh the tab during one pending transaction and confirm the same hash reappears without a second approval.
2. **JoyID Testnet.** Connect the primary passkey. On BPT load the three live vault asks and review a two-level sweep. Compare returned fees and capacity with the review and share any WebAuthn or signed-size error along with the displayed hash. Use a referred fill and check the split when a funded shard is available.
3. **MetaMask.** Connect the standard OmniLock account. Fund a small BPT vault, check its depth from another wallet, and replace or exit it. Compare the returned token and CKB balances after confirmation. Register a community and claim fees only when there is an actual collector balance to reconcile.
4. **Recovery.** With one approved transaction pending, reload the browser and restart only the Phase 2 service. Confirm its status and holdings reconcile without another signature. For independent recovery, keep the Recovery tab open, block the Brant app origin while allowing Pudge RPC, and cancel or exit a test order/vault via L1. For launch custody, export the canonical proof request and construct its proof with the pinned native prover before approving the direct withdrawal.

A verified Pudge receipt, successful reload and matched balance are required to mark a wallet journey accepted. Available curve value and volume come from canonical curve transitions. Maker liquidity comes from loaded executable depth. Secondary volume covers confirmed trades observed by this Brant service. External token supply and market cap require independently verified supply data.

The Phase 2 service is separate from `brant-jqt-web` and mounts its own volume. Railway Free permits a single volume. Plan the eventual volume cutover only after a verified hosted JQT backup, or keep both on a plan that supports two volumes.

## Confirmed Pudge setup and hosted browser evidence

| Operation | Block | Transaction |
| --- | ---: | --- |
| Registration and two platform collectors | 23,575,911 | `0x82581bfb15d9655938021a8a019770c7fd548dfe636bd32289f00d0ad59c8296` |
| Orchard launch | 23,575,946 | `0x26f2f0e14a6e81306c90e1e4eb0b5a037fff56abf2bed8ee112dad1c2009a430` |
| BPT issuance | 23,576,016 | `0x694b5bc1db23ab199d7e5f95b91b78e042457e04edbc2070ca2c049f3c40a5ea` |
| BPT Maker Vault | 23,576,055 | `0x63a3cde206346caf114fd9712942c9cd684247c6d46263d7c18a1a586bafa080` |

Railway deployment `fca9e3e1-7a0f-4d3d-89cf-96503326a310` served both listed markets in a Chromium smoke test. The phase 2 health endpoint returned Pudge and an available journal. The browser confirmed the Pudge genesis and recorded zero API 4xx/5xx responses or page errors. Orchard recovered 1,000,000 ORCH of inventory and zero traded reserve. BPT returned asks of 250 for 2.5 CKB, 500 for 6 CKB, and 1,000 for 15 CKB, and a bid of 250 for 2 CKB. These totals are gross quotes. The smoke checked executable depth and did not use a taker wallet.

The Phase 2 deployment reports serverless enabled and no GitHub repository source. The JQT deployment remained `fd13dc93-36b1-4ef1-a57d-121d8f771988`; both service volumes were retained. Hosted JQT backup verification and the real-wallet trading and recovery checklist remain open.

## Unified Brant frontend

The Phase 2 runtime uses the existing Brant product routes. Markets combines the legacy directory and the Phase 2 journal catalog. Each Phase 2 token has a canonical market URL with the Brant trade layout and shared price chart. Portfolio opens funded orders, Maker Vaults, wallet holdings and independent recovery. Activity includes exchange journal outcomes. Launch supports fractional issuance and existing-token import alongside the legacy launch and recovery flow. Community handles referral links, campaigns and fee claims.

On the unified build, the former public exchange URL redirects to Markets, or to Community for an existing referral link. The engineering desk remains available only in the isolated qualification profile. The deployment continues to use the original Phase 2 Railway service, Pudge manifest and SQLite volume.

Run the production build and legacy browser suite from `apps/trade-testnet`. Run the new browser suite with `node tests/phase2-hosted-ui.mjs <preview-origin>` and `CHROMIUM_PATH` set to Chromium. It checks market navigation, both BPT depth sides, the ORCH launch curve, maker and recovery controls, launch/import, community, activity, themes, translations, responsive widths and API errors. It reports catalog and first-depth timings per viewport without using a wallet.
