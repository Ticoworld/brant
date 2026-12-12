# P1.3 wallet compatibility evidence and contract decision

**Status** PARTIAL. Baseline d01310f6847b0688624104ef9b56c090a294f257.

The matrix below covers the existing application. The recovered isolated `data1` OmniLock candidate has a different CKB owner lock from the standard CCC MetaMask profile. Its native evidence and remaining acceptance steps are recorded in the [P1.3-B qualification](BRANT_P1_3_B_QUALIFICATION.md).

| Wallet and lock profile | Connection and session handling | Buy, Sell and confirmation | Independent recovery |
| --- | --- | --- | --- |
| UTXO Global CKB, standard secp | Windows Chromium with the installed CCC adapter and mocked extension/RPC. The real extension was used in the WO2 standalone signer on Pudge. | Existing isolated Buy/Sell and canonical evidence used disposable native signers. In-app extension Buy, Sell and rejection still need owner-operated acceptance. | Real Pudge WO2 exit settled 3 RVK. Backend-off replay reconciled the remaining entitlement. |
| JoyID CKB passkey | CCC implements a browser popup. A real passkey session and its main key, subkey and account transitions are untested here. | Current market rejects the JoyID lock. | Current custody withdrawal requires a standard secp owner. |
| MetaMask, modern OmniLock EVM | CCC uses EIP-6963 discovery and a CKB-domain personal signature. Real extension lifecycle untested here. | Current market rejects the OmniLock profile. | Current custody withdrawal requires a standard secp owner. |
| UniSat, Xverse, OKX BTC and UTXO Global BTC | CCC documents Bitcoin signer paths. Actual wallet, address mode and device compatibility remain untested here. | Bitcoin OmniLock uses a distinct Bitcoin message signature and is rejected by the current market. | Current custody withdrawal requires a standard secp owner. |

Evidence: [WO2 public independent exit](CURRENT_STATE.md#p11--wo2-independent-public-exit--pass-2026-12-11), [TP03 isolated browser and replay](ui-redesign/INTEGRATION.md#tp03-closure-qualification), [WO11 authority and lock research](WO11_WALLET_COMPATIBILITY_DECISION.md), [CCC signing profiles](https://docs.ckbccc.com/en/docs/concepts/signer), [JoyID contract and deps](https://docs.joyid.dev/guide/ckb/smart-contract).

The production build and TypeScript check passed. The Chromium session regression used the actual CCC adapter with a mocked provider and RPC to verify account switching, disconnect, wrong genesis, and recovery when an account lookup fails. A failed lookup now clears the previously verified owner and balances until revalidation. The standalone mock-provider regression verified the exact signed withdrawal and preserved its TMS1 witness.

## PM decision on the contract boundary

Gate 2 checks standard_owner in the Buy funding input, Sell authority and funding inputs, and custody withdrawal funding input. Custody also checks owner inputs when applying entitlement updates. Launch initialization uses the same predicate. These checks are baked into the deployed script hashes. Funding construction, occupied capacity, witness serialization, the signature verifier and the recovery CLI are also specialized for the existing secp profile. Relaxing the connector gate cannot change any of those constraints.

Proposed scope for review is a versioned market and custody profile on isolated CKB, starting with a qualified JoyID main-key path and then modern OmniLock EVM with exact normal-mode args. Keep subkeys and BTC as separate profiles because dependencies and witness rules differ. Pin authorized lock identity, executable code provenance and dependency policy, and prove every spend requires owner consent to the exact transaction. Derive occupied capacity and fee bounds from the qualified script and serialized witness. Reuse full lock-hash ownership, immutable reviews, canonical settlement and backend-off replay. Require native tests that reject wrong owners, modified terms, reused proofs, payment-only paths and unapproved modes before admitting a profile.

Legacy markets and their entitlements remain spendable under their original scripts. A versioned market would have a new identity, verifier and recovery rules. Any migration would need an explicitly authorized, conservation-checked exit and re-entry or separately qualified migration mechanism, with reconciled balances and a working legacy exit. PM review is required before contract edits or new deployments.

The next real standard-secp proof uses a funded disposable Pudge account in the owner’s UTXO Global extension. It covers session changes and rejected approval, followed by individually approved Buy and Sell and canonical balance checks. Reuse the existing WO2 public exit rather than spending again solely to duplicate that evidence.
