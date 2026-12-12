# P1.3-B candidate qualification

**Status** PARTIAL. The versioned contract build is isolated. The application continues to select legacy markets. The recovered `data1` OmniLock result below extends the earlier qualification.

| Profile | Candidate policy | Evidence |
| --- | --- | --- |
| Standard CKB secp256k1 | Existing exact standard lock and full owner hash | Native disposable secp initial and subsequent Buy transactions committed on the candidate in a separate private chain. Earlier WO2 established real UTXO Global backend-independent recovery on the legacy version. |
| JoyID P-256 main key | Exact testnet type, 22-byte args with 0001 prefix, full group witness mode 01, and pinned code dependencies | Host policy test with simulated CKB syscalls. Real passkey signing and native lifecycle remain unqualified. |
| Modern MetaMask OmniLock | Exact testnet type and 22-byte args with identity 0x12 and flags 0x00, with pinned code dependencies | Host policy test with simulated CKB syscalls. Real extension signing and native lifecycle remain unqualified. |
| BTC OmniLock | Excluded by the candidate's exhaustive identity check | Installed CCC Xverse adapter asks for the Payment address and ECDSA message signing. Qualification must bind the address to the exact public key and verify a recoverable compact ECDSA signature. Taproot and BIP-322 flows require a separate profile. |

The candidate delegates signature validation to CKB lock execution. The policy checks every expected typed dependency against both its type hash and executable data hash. A changed binary under the same type is rejected. The pins come from retained WO11 Pudge samples. Source-to-binary equivalence and native authentication still require positive evidence. A dependency upgrade may require requalification and a new contract version. For isolated positive tests, native wallet dependencies with new local type IDs must use explicit isolated policy pins derived from the same verified executable bytes.

The custody path still takes an owner-locked plain funding cell and returns change to the same full lock hash. That returned cell can authorize another operation if funded and live. The withdrawal still needs enough CKB for the xUDT output's occupied capacity, the change cell and fees. The batch builder derives occupied capacity from the actual change lock. The proposed same-market profiles share one curve and custody root. Legacy markets retain their original identities and independent exit. Any transfer to a new market requires explicit authorization and independently reconciled balances.

The host test exercised the secp fallback, the first input of a JoyID lock group, the Launch issuer payload, wrong JoyID witness mode and encoding, changed dependency data, a duplicate type with different code, all alternate OmniLock flags and all alternate identities. The RISC-V candidate built with Clang 18 and Rust's bundled LLD using the historical pinned secp sources. The canonical compiler and the full atomic initializer path still need qualification.

The three-owner fixture generated a single-person batch and stopped. The four-owner rerun completed with native secp signers, including initial purchase, subsequent buys, batch, sales and a custody withdrawal. The standard fixture reconciled 1,988 inventory, 11 internal and 1 withdrawn token against 2,000 issued. Withdrawal `0x9e77862e177c16f697f0833beb10d3cd3dc016f531912877e0633295a0fa61bb` consumed `0x2081ee` cycles. The local reports are under WSL `/tmp/brant-wallet-run.pCQvqQ/evidence/native-1797070272945`. With Brant stopped, the independent full-block collector scanned 28 canonical blocks and verified seven custody transitions without an indexer. It reconstructed 11 tokens in custody and 11 total entitlements. The sampled owner had five remaining tokens at revision three. Application integration of the candidate remains pending.

## Owner-operated UTXO Global test

Use the accepted Brant build in a desktop Chromium profile with the UTXO Global extension and a funded disposable standard-lock Pudge account. Record browser and extension versions. Check connection, rejection, account switch, wrong-network handling and disconnect. First review a Buy and decline it in the wallet. Verify no new transaction journal or spend. Then prepare a fresh Buy, record the amount, fee, exact hash and before balance, and request individual approval. After canonical confirmation, reconcile the wallet and internal entitlement. Prepare a fresh Sell with the resulting position and request individual approval for that exact transaction. Reconcile both sides after canonical confirmation. The prior WO2 receipt covers the owner-operated legacy exit. Public signing and submission require separate owner approval per transaction.

## Follow-up qualification

- **VERIFIED** The application planner ran the candidate's atomic Launch on the isolated chain with two funding cells from the same disposable secp lock group. The planner checks explicit candidate code hashes against live dependencies and rejects candidate overrides on Pudge. Canonical Launch `0xa7d28883dc2b4082faa59dd789009285089ae14e8ab405daa7faa5261bd8fe65` used `0x20198e` cycles. Buy, Sell and withdrawal also committed. The final accounting was 1,227 inventory, six custody tokens and one withdrawn token against 1,234 issued. Six negative Launch cases tested supply, reserve, root, proof availability, genesis and fees. The receipts are in WSL `/tmp/brant-wallet-atomic.WpoIWY/evidence/native-1797073393193/atomic-market-qualification.json`.
- **VERIFIED** `tests/omnilock-native.mjs` installed the byte-exact WO11 OmniLock executable behind a newly issued local Type ID and used the installed CCC EVM signer with a disposable ECDSA key. The node rejected the unsigned and output-modified spends. Transaction `0xbc9f766b44152abe588ad8959dcb50efa7baf48c043b7b3e5bbf5c6a4f17a3d4` committed at height 18 after a successful signed estimate of `0x1628e9` cycles. This run tested a plain CKB spend. Extension interaction and market admission under the isolated Type ID are pending.
- **VERIFIED** A read-only Pudge lookup found changed executables under both the JoyID primary Type ID and its first auxiliary Type ID. Their current live data hashes are `0x7821abbf9119f9accc9ba81c4f5d90b69afc4efeaf5886ecf31b2198b10806b7` and `0x497beeb6346d53dc7217231e7de9749a1e163973e1227976117c3ebea82ae9e8`. The historical bytes for all five pinned JoyID dependencies and the OmniLock executable were recovered from committed history and matched their pinned data and type hashes. They are available locally for isolated testing. The candidate rejects the replacement JoyID executables.

At checkpoint `b0ab9f6`, application integration, mixed-wallet market execution, and profile-specific independent withdrawals were open. The recovered run below adds isolated mixed-wallet execution. The owner-operated steps appear under wallet-connected acceptance.

## Recovered isolated run on December 12, 2026

**VERIFIED from retained receipts and RPC trace.** Run `native-1797075313542` used isolated genesis `0xe2924e67146db15d48fd7107f6a3d11d87daefac442251abe5a615a191467b6c`. Each market receipt records commitment and has a matching height-to-block-hash read. The run completed at about 12:42 WAT.

| Operation | Block | CKB-VM cycles |
| --- | ---: | ---: |
| Atomic Launch with standard secp funding | 20 | `0x1fc83f` |
| Mixed OmniLock and secp batch Buy | 24 | `0x3d95e7` |
| OmniLock Buy | 28 | `0x201c1b` |
| OmniLock Sell | 32 | `0x201679` |
| OmniLock withdrawal after code republication | 44 | `0x1e1028` |

The run recorded 1,225 inventory, 8 custody and 1 withdrawn token against 1,234 issued. The withdrawal output held 144 CKB of occupied capacity. The six retained Launch rejections cover inflated supply, wrong reserve, wrong root, withheld proof, wrong genesis and excess fees. The withdrawal spent under the same full owner lock after the original code cell was consumed, its vendor Type ID was retained under replacement bytes, and the exact original executable was published at a new outpoint without that Type ID.

### Wallet profile and recovery boundary

| Profile | Actual qualification |
| --- | --- |
| Recovered `data1` OmniLock | Exact executable data hash `0x6b29b6f10346b43c540e53806ba88ba0fe3a0c3a29d7448ef555840c8f8318fa`, with normal-mode args `0x12 ‖ EVM address ‖ 0x00`. The harness overrides CCC's known-script and dependency resolution and uses a disposable local signer through CCC's EVM signing code. |
| Standard CCC MetaMask on Pudge | Installed CCC resolves OmniLock through the vendor `type` hash `0xf329effd1c475a2978453c8600e1eaf0bc2087ee093c3ee64cc96ec6847752cb`. Even with the same EVM address and args, the different CKB script yields a different address and full owner identity. Real extension signing and app trading for either profile remain open. |
| UTXO Global standard secp | Real standalone WO2 Pudge exit and independent replay are already qualified for the legacy market. Real in-app approval, rejection, Buy and Sell remain open. |
| JoyID and BTC | JoyID main-key host-policy evidence is available. Real passkey signing, native lifecycle and replacement binary qualification remain open. BTC profiles remain outside the candidate. |

**DERIVED.** Byte-exact republication can replace a spent executable outpoint for this `data1` lock while preserving the full owner identity. Recovery still requires the exact bytes, a usable live dependency, owner authorization, sufficient CKB for capacity and fees, and verified custody state. Independent history reconstruction and backend-off withdrawal for this candidate remain unqualified. The standard-secp replay is a separate result.

### Evidence and build provenance

The protected local checkpoint is `../Brant_Archive/external-records/p1.3-b-20261212/` relative to the checkout. Its 61-file `sha256.json` inventories copied receipts, RPC and event traces, node logs, rejection records, build artifacts, tooling inputs, pinned source archives and wallet dependency binaries. The manifest SHA-256 is `a4a2a302bb853f30014760f1b56e3f74cc6d7484a3976f725730348afee3ab16`.

The recovered harness is `apps/trade-testnet/tests/durable-omnilock-market.mjs`. It uses the post-initialization callback in `atomic-market-v2-custom-native.mjs` and the candidate policy in `labs/trade-v2-token/gate2/wallet-v1/owner_profiles.h`. The retained runner differs from the checkpoint runner by the isolated loopback RPC port, 19234, recorded in `durable-run/runner-port.patch`. The harness takes the archived OmniLock file through `BRANT_TEST_OMNI_BINARY`.

**VERIFIED by offline byte comparison.** All six archived candidate executables match the isolated genesis transaction `0xd1d8a13da39c0d682a052e7fa0b461140878f92719bd56989fa63cfe345e61d9` in the RPC trace. Output indexes 9–14 hold `marker_candidate`, `market_smt`, `owner_lineage_candidate`, `custody_smt`, `custody_marker` and `atomic_initializer`, respectively. The archived OmniLock bytes match both publication transactions. The checkpoint retains the Clang compatibility wrapper, generated headers, initializer object, secp configure inputs and logs. The observed setup used Clang 18.1.3 and Rust 1.98.1's bundled LLD. CKB system scripts were pinned at `72eb92fca090700dcb398cd8cad8fbd8bad40355` with secp256k1 at `3ffde18a060aaf4df5b81e7d88355f1e99874650`. A clean source-to-binary rebuild with the canonical toolchain remains unverified.

## Shortest path to wallet-connected acceptance

1. For the first genuine application result, use the accepted Brant build and a funded disposable standard-lock Pudge account in desktop UTXO Global, under a separately approved test session. Record versions and check connection, account switch, wrong network and disconnect. Reject one Buy and verify no spend or journal entry. Approve a fresh Buy and then a fresh Sell individually, reconciling the exact hash, fee, confirmed balance and entitlement after each. Reuse the existing WO2 recovery evidence for this legacy profile.
2. For P1.3-B specifically, PM authorizes an isolated app session that derives the `data1` owner from the real MetaMask address and resolves the pinned dependency. The owner connects a disposable MetaMask account, checks the displayed CKB lock and isolated genesis, rejects one transaction review, then approves each fresh `CKB transaction: …` personal-sign prompt for Buy and Sell after reviewing the destination, amount, fee and transaction identity. Reconcile both canonical receipts and the reload state. With the Brant backend stopped, independently reconstruct entitlement and ask the owner to approve the reviewed withdrawal through that recovery path.
3. Record JoyID separately once an isolated main-key flow is ready. The owner connects a disposable P-256 main credential and completes each explicit passkey prompt after review. Publish support only for wallet, browser, network and lock combinations that completed the required checks.
