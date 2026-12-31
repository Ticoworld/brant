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
