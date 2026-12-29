# P1.4 controlled user-trial checklist

**Status** PREPARATION ONLY. PM authorization is required before inviting independent users.

## Public wallet scope for PM review

| Wallet and market | Trial scope |
| --- | --- |
| JoyID Testnet main key on JQT/CKB | Candidate lifecycle verified with one disposable account in desktop Chrome through the hosted raw transaction ceremony. Prepare an operator-led pilot using individual reviews. Confirm the tester's actual account and funding before creating a transaction. [JQT qualification](P13C_PUDGE_JOYID_CANDIDATE_PLAN.md#confirmed-independent-withdrawal) |
| UTXO Global standard CKB lock on JQT/CKB | Installed extension rejection, Buy and Sell verified on Pudge, with canonical custody and payout reconciliation. Stage this for the operator-led pilot after the remaining real account, network and browser reload checks. [JQT UTXO Global evidence](BRANT_P1_3_C_ACCEPTANCE.md#rejection-results-and-unsigned-jqt-buy) |
| UTXO Global standard CKB lock on legacy RVK/CKB | Legacy rejection, Buy, Sell and reload reconciliation verified in desktop Chrome. Keep any legacy baseline exercise separately scoped. JQT enrollment depends on the candidate acceptance result. [Legacy wallet evidence](BRANT_P1_3_C_ACCEPTANCE.md#utxo-global-signing-boundary) |
| MetaMask isolated OmniLock | Retain as isolated P1.3 evidence. Public trial enrollment requires public profile qualification. |

Proposed first cohort is two independent desktop Chrome testers, subject to PM approval and a repeatable operator-led review flow for each tester's distinct wallet. Agree on funding and a separate recovery exercise before scheduling. Record native capacity tied up in recovery cells separately from fees. Keep the trial local and uninvited until the candidate wallet scope and Railway deployment gate are reviewed.

## Trial environment

- Use the reviewed Brant candidate build from the authoritative `main` checkout.
- Use CKB Pudge Testnet and testnet CKB only.
- Publish only wallet and network combinations that have a completed P1.3 row.
- Keep public qualification evidence separate from isolated-chain evidence.
- Disable Railway auto-deploy before any push or hosted trial.
- Give each tester a disposable wallet and test asset allocation. Do not request seed phrases or private keys.

## Tester journey

1. Record browser, wallet, device, network, account and lock profile.
2. Connect and verify the displayed address, lock identity, network and available balance.
3. Switch accounts, return to the original account, disconnect and reconnect.
4. Review a Buy and reject it. Confirm there is no submission or pending journal entry.
5. Review and approve one Buy. Record the exact amount, fee, transaction hash, canonical block and reconciled entitlement.
6. Review and approve one Sell from the resulting position. Record the same fields.
7. Reload and confirm the position and Activity history recover from canonical state.
8. Record whether the user understood the review, completed the first trade, abandoned the flow, or returned for a second session.
9. Report issues with a reproducible step, wallet profile, network, transaction hash when applicable and evidence path.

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
