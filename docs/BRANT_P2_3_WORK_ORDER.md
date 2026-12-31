# Brant P2.3 integration work order

**Prepared for review.** Integration starts only from a reviewed P2.2 release checkpoint. No public transaction, deployment, or change to the P1.4 trial is part of this work order.

## Integrate the native protocols

1. Load an explicit chain and contract manifest. Pin the genesis, core script hashes and live dependency outpoints for each supported engine and fee profile. Keep the verified fee-free standalone and flat Maker Vault available. Preserve existing launch and withdrawal contracts and wallet profiles.
2. Expose authenticated live depth for standalone orders and vault ladders. Tie quotes to exact outpoints and quantities. Show stale funding, contention, and missing fee liquidity as distinct conditions before approval. Support pagination and fragmented funding without a separate arbitrary order or level limit.
3. Present gross consideration, trade fees, referral allocation, network fee, and occupied or returned capacity in the review. A vault's whole funded book and individual executable levels are separate quantities. Keep fee-on and fee-free contracts explicit in review and discovery.
4. Discover and validate eligible recipient-funded collectors by registry and payout lock. Choose among independent shards and refresh the review on a competing spend. Wallet approval must commit to the exact referral, inputs, fees and outputs. Serve independent withdrawal, maker cancellation and collector claims using canonical CKB evidence.
5. Integrate the durable review journal with normal submission and process restart. Lock wallet funding during approval, release reservations after canonical inclusion or an authenticated competing spend, and keep uncertain attempts reserved. Recheck all inputs and the current chain before creating a new approval. The application must expose user-readable reconciliation status without requesting duplicate signatures.

## Acceptance

- Reproduce the isolated P2.2 results from a clean checkout and selected toolchain. Compare signed transaction fees, execution size and locked capacity with the documented benchmark contracts.
- Run independent users through a one-sided trade, a multi-level sweep, funded order cancellation, vault replacement and exit, collector claim, and launch-market withdrawal. Check restarted client and backend-independent recovery against canonical receipts.
- Qualify standard secp256k1, OmniLock, and JoyID approval for the fee profiles selected for integration. Test wallet cancellation, account and network switching, stale quotes, lost fill races, exhausted or retired collectors, and referral revocation.
- Check concurrency with multiple collateral-funded shards and realistic wallet fragmentation. Benchmark any added integration overhead using actual signed transactions. Retain the verified fallback if the selected operating profile cannot meet wallet, capital, or recovery requirements.
- Keep existing P1.4 and P2.1 regression gates. Obtain separate approval for any public contract publication or fee activation and verify the Railway autodeploy gate before a push.
