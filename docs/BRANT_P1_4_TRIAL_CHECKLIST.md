# P1.4 controlled user-trial checklist

**Status** P1.3 is closed. Start P1.4 with one external tester after the deployment smoke checks. Trycove setup is separate. [JQT preview](https://brant-jqt-web-production.up.railway.app/market/0x6679ff1b9535968829a51acec3a30e3905afbe12c1126af09c10ab0593f75513) · [Hosting checkpoint](BRANT_P1_4_HOSTING.md#hosted-checkpoint)

## Public wallet scope for PM review

| Wallet and market | Trial scope |
| --- | --- |
| JoyID Testnet main key on JQT/CKB | Use a disposable Testnet main key in desktop Chrome. [JQT qualification](P13C_PUDGE_JOYID_CANDIDATE_PLAN.md#confirmed-independent-withdrawal) |
| UTXO Global standard CKB lock on JQT/CKB | Use the installed CKB extension in desktop Chrome. [JQT UTXO Global evidence](BRANT_P1_3_C_ACCEPTANCE.md#browser-account-switch-and-reload-completed) |
| UTXO Global standard CKB lock on legacy RVK/CKB | Legacy rejection, Buy, Sell and reload reconciliation verified in desktop Chrome. Keep any legacy baseline exercise separately scoped. [Legacy wallet evidence](BRANT_P1_3_C_ACCEPTANCE.md#utxo-global-signing-boundary) |
| MetaMask isolated OmniLock | Retain as isolated P1.3 evidence. Public trial enrollment requires public profile qualification. |

Prepare one external desktop Chrome session using either qualified JQT wallet. The tester creates a disposable wallet and funds the displayed Pudge address. Verify a plain, spendable cell with at least 300 testnet CKB before starting. If the faucet cannot supply an eligible cell, prepare a separately approved transfer. Record token cell capacity separately from fees. [Nervos testnet faucet](https://faucet.nervos.org/)

Ask the tester to reject a Buy, buy two JQT, sell one, reload and withdraw the remaining one. JQT has zero decimals. Enter any CKB budget and use the displayed minimum and resulting whole-token quantity to choose the amount. Check the quote and fee before each wallet confirmation. Success means the tester finishes with canonical receipts and reconciled balances without operator assistance. Retain prior concurrency evidence and record any stale quote observed during the trial.

For each tester, collect a session label, browser and wallet versions, public testnet address, elapsed time to first Buy, completion or abandonment reason, the three successful transaction hashes, and the rejected review hash if displayed. Ask what they expected on rejection, what was unclear about funding or recovery, and whether they would return. Verify receipts, block hashes, asset quantities, fees and output ownership against Pudge RPC before marking a result passed.

## Trial environment

- Use the reviewed Brant candidate build from the authoritative `main` checkout.
- Use CKB Pudge Testnet and testnet CKB only.
- Publish only wallet and network combinations that have a completed P1.3 row.
- Keep public qualification evidence separate from isolated-chain evidence.
- Use explicit uploads for the dedicated preview. Verify legacy Railway auto-deploy is disabled before pushing to GitHub.
- Give each tester a disposable wallet and test asset allocation. Do not request seed phrases or private keys.

## Tester journey

1. Record browser, wallet, device, network, account and lock profile.
2. Connect and verify the displayed address, lock identity, network and available balance.
3. Switch accounts, return to the original account, disconnect and reconnect.
4. Review a Buy and reject it. Confirm there is no submission or pending journal entry.
5. Review and approve one Buy. Record the exact amount, fee, transaction hash, canonical block and reconciled entitlement.
6. Review and approve one Sell from the resulting position. Record the same fields.
7. Reload and confirm the position and Activity history recover from canonical state.
8. Review and withdraw the remaining JQT from Portfolio. Verify the destination in the wallet and record the withdrawal hash and resulting custody balance. The independent backend-off evidence remains in the P1.3 acceptance record.
9. Record whether the user understood the review, completed the first trade, abandoned the flow, or returned for a second session.
10. Report issues with a reproducible step, wallet profile, network, transaction hash when applicable and evidence path.

## Trial stop conditions

- Wrong network, unsupported lock, stale balance, missing canonical confirmation or a changed transaction review.
- Any request for a private key, seed phrase or unattended signing.
- Any mismatch in asset conservation, fee, owner identity, market identity or recovery state.
- Any wallet path that has not passed its P1.3 qualification row.

## PM review fields

- Approved wallet profiles and browser combinations.
- Tester count and invitation scope.
- Test asset and CKB funding plan.
- First-trade success, abandonment reason and return-session measurement.
- Independent recovery plan for eligible positions.
- Owner for incident triage and evidence retention.
