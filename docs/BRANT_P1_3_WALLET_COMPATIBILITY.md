# Phase 1 / P1.3 — Wallet compatibility

**Status** Implementation authorized from `d01310f`. See the [qualification and contract decision](BRANT_P1_3_QUALIFICATION.md) for the current result and remaining gates.

## Outcome

Publish an evidence-backed support matrix for wallets that people can use to trade on Brant and recover eligible assets. Start from the accepted main baseline and reuse the CCC connector, transaction verification and independent recovery flows. Use the existing WO2 evidence as the baseline for the UTXO Global standalone exit.

## Proposed test scope

- Prioritize UTXO Global and JoyID. The PM selects additional CCC wallets and browser or device combinations based on tester needs. Record wallet version, device, browser, network, account and lock type for each tested combination.
- Use an isolated chain and disposable test assets for repeatable tests. Exercise connect, disconnect, account switch, wrong-network handling, wallet rejection and reload. After account or network changes, verify that quotes, balances and pending state are associated with the correct wallet.
- Exercise one Buy and one Sell through exact transaction review, wallet approval, canonical confirmation and balance reconciliation for each supported path. Verify eligible recovery through the existing independent workflow and identify any restrictions by lock or wallet.
- Review a bounded owner-operated Pudge test plan after isolated testing. Public signing and submission require individual owner approval for each transaction. Retain the canonical receipts and recovery evidence for any approved public test.

## Acceptance for PM review

- Each matrix row records the actual result and evidence for connection, approval, rejection, disconnect, account switch, Buy, Sell and eligible recovery. Label isolated evidence, public Pudge evidence, unsupported paths and untested paths explicitly.
- Verify exact user authorization, the wallet and network guards, accurate confirmation and balance status, and independent recovery where eligible.
- Record the actionable compatibility blockers and their impact on early testers. PM reviews the supported matrix and scope before the milestone closes.

Existing feature gates apply throughout. Deployment, mainnet, new contracts and P1.4 require separate authorization.

## Execution checkpoint 2026-12-20

The authoritative checkout is at `01af767d3d7b9f607aec4480e468f9cbffb98871`. Typecheck, production build, accounting, curve, transaction layout, lineage, production-gate, concurrent-trading and market-service recovery regressions passed. See [the execution checkpoint](BRANT_P1_3_EXECUTION_20261220.md) for the evidence boundary and current matrix.

Real UTXO Global extension approval, real MetaMask extension approval and the JoyID P-256 main-key lifecycle remain open. The isolated EIP-6963 regression and retained native mixed-wallet receipts are not founder acceptance. BTC OmniLock, JoyID subkeys and Bitcoin signer profiles remain unsupported for this candidate.
