# P1.3-C wallet-connected application acceptance

**Status PARTIAL.** PM authorized bounded isolated integration from `da89320df9f6ec407500c2d64d732e98d5f5a05f`. Founder wallet acceptance and the JoyID native lifecycle remain open.

## Final acceptance checkpoint from `3a04d06`

| Profile | Retained acceptance | Remaining founder checks |
| --- | --- | --- |
| JoyID Testnet main key on JQT | Rejection, Buy, Sell, canonical reconciliation and backend-off withdrawal. | Complete for this profile. [Canonical evidence](P13C_PUDGE_JOYID_CANDIDATE_PLAN.md#confirmed-independent-withdrawal) |
| UTXO Global on legacy RVK | Installed extension rejection, Buy, Sell and reload reconciliation. | Retain as legacy evidence. |
| UTXO Global standard CKB lock on JQT | Previously used Pudge account and its live 4,627.70235882 CKB cell checked. A rejection-only review was prepared from the confirmed JQT market and custody successors, with the Pudge secp dependency included. | Confirm real rejection, account and network lifecycle, separately approve Buy and Sell, then reconcile after reload. |
| MetaMask isolated OmniLock | Installed extension Buy, Sell and independent withdrawal. | One observed signing rejection with live inputs and no submission. |

The staged JQT UTXO Global rejection review for 1 JQT at 19 CKB plus 0.01 CKB fee is `0xa237d3b4591ec5a4785314f567aeff660ba6617a54d3572d313b2e81ad75a91f`. The review file is `%LOCALAPPDATA%\Brant-P13C\jqt-utxo-rejection-1798532887551.json`, SHA-256 `56bcacd8616cb795341174639a1ffcc26d0289e78de81e6c01875f1d2ba3eec6`. The loopback server validates live inputs and dependencies and exposes no submission route in this mode.

The isolated MetaMask rejection review uses the retained `8dadccf6` chain and its ATM market. The documented block-assembler procedure funded the same MetaMask EVM account's isolated `data1` lock with native test capacity. The previous assembler settings were restored after funding. The app's normal review builder prepared an isolated Buy of 1 ATM for 21 CKB plus a 0.01 CKB fee. The review hash is `0x41f35ddfbe67668599bfcda4b0d49fe47fdc0b3e6b96e838cb9fcc9ac2515473`. All five inputs were live and the hash was unknown before the ceremony. The review is `%LOCALAPPDATA%\Brant-P13C\metamask-rejection-review-1798537561597.json`. The real rejection is pending.

The production build and typecheck passed. Targeted regressions passed for curve and capacity accounting, unsigned transaction and withdrawal layout, local review, pinned candidate publication planning, standard-secp signature and wallet verification, the UTXO Global adapter with a disposable provider, JoyID raw transaction fixtures, production route gating, and canonical history recovery across restarts. The older isolated OmniLock integration check requires its own genesis at port 19234 and was unavailable in this run. The staged rejection review and eventual extension result are separate evidence.

### Rejection results and unsigned JQT Buy

- **UTXO Global on JQT.** The owner rejected the signing prompt. The review server retained the wallet callback “User rejected the request.” An independent Pudge RPC check found the exact review hash unknown and all five inputs live. The callback is retained at `%LOCALAPPDATA%\Brant-P13C\jqt-utxo-rejection-a237d3b4\rejection.json`.
- **MetaMask isolated OmniLock.** The owner reported rejecting the wallet prompt. Independent RPC found the exact review hash unknown and all five inputs live on the verified isolated genesis. The supplied screenshot shows the correct account and the 21.01 CKB review in the ready state after the reported rejection. The provider callback was not captured. The chain checks for both reviews are retained in `%LOCALAPPDATA%\Brant-P13C\p13-verified-rejection-chain-checks-1798541533197.json`.
- **Fresh UTXO Global Buy on JQT.** Unsigned transaction `0x6545ad46230c84f4cbe309a83072fc984043fc882e775e2363e9c139d28b22d4` purchases 1 JQT for 19 CKB plus a 0.0099 CKB fee and returns 4,608.69245882 CKB to the reviewed standard-lock account. The distinct hash uses the verified live JQT state and Pudge secp dependency. The review is `%LOCALAPPDATA%\Brant-P13C\jqt-utxo-buy-review-1798541963398.json`, SHA-256 `be5f0e0ff06c5df4265c5acea9def1446af05eb526ab26e95868c73db342f3ed`. The Buy requires separate owner approval before wallet signing.

The owner separately approved and signed the exact UTXO Global JQT Buy. Two Pudge nodes reported commitment at block 23,546,843, hash `0x35e1518998a4707657816b7ef9810c4d34521d6036213ef7f2a8c2a4ae104f64`. Canonical block, standard-secp signature, unmodified proof witness and all five live outputs verified. The wallet's custody entitlement increased from 7 JQT to 8 JQT and market inventory decreased to 1,225 JQT. The receipt is `%LOCALAPPDATA%\Brant-P13C\jqt-utxo-buy-confirmed-1798551333126.json`, SHA-256 `6436f004c21b2fa3eae2948d06626c895f1f0d3b4a4b2c7d89c04f664b58ba2fa`.

The new unsigned Sell `0x1ff100aa8c780bac398654cf5e16ab40b13af1b2d74a7d72617611d4a2a7ec6f` sells 1 JQT for 19 CKB gross, 0.01 CKB fee and 18.99 CKB net. It uses the verified Buy successor cells and would return the custody entitlement to 7 JQT. The review is `%LOCALAPPDATA%\Brant-P13C\jqt-utxo-sell-review-1798551333128.json`, SHA-256 `7b24d7d4e3adb60290c4b0293a406cb81e2c278ff84142f3656c35a204a62b51`. Owner approval is pending.

## Local sessions

| Session | Address | Scope |
| --- | --- | --- |
| UTXO Global | [Legacy RVK market](http://127.0.0.1:3151/market/pudge-xudt) | Existing standard-lock Pudge flow. Each public transaction requires separate founder approval. |
| MetaMask | [Isolated ATM market](http://127.0.0.1:3152/market/0x7c612b86b837d5edcd7dbbcf5873103cc4cdc992149b8a60a5861f67fac400a9) | CKB dev chain on loopback RPC port 19234, genesis `0xe2924e67146db15d48fd7107f6a3d11d87daefac442251abe5a615a191467b6c`. |
| Independent signer | [Isolated OmniLock review signer](http://127.0.0.1:3153/?isolated-omnilock=1) | Static files and direct CKB RPC. Exports a signed review for separate CLI verification and submission. |
| JoyID | Isolated market wallet chooser | Connection preflight only. Treat a real passkey ceremony as a separate qualification row. |

The isolated node is a copy of the P1.3-B evidence chain. Its original spec file is referenced by absolute path to preserve the exact stored spec hash. The isolated app configuration is in `%LOCALAPPDATA%/Brant-P13C/isolated.json`. Development-only configuration enables the captured initialization and the alternative wallet profile. The production configuration keeps its existing wallet and market paths.

The isolated MetaMask profile uses `data1` with the pinned OmniLock executable hash and args `0x12 ‖ EVM address ‖ 0x00`. Standard CCC MetaMask Pudge addresses use the vendor `type` hash. The two profiles derive distinct CKB locks, addresses, balances and custody owners from the same EVM address. Use the isolated CKB address displayed in Brant for isolated funding and recovery.

## Verified regression

- An injected MetaMask-shaped EIP-6963 provider rejected a reviewed Buy without a journal entry or submission. A fresh in-memory EVM signer then approved trades through the actual app against native CKB funding on the cloned chain. Buy `0x67be1b15db773543fab2a8d3b6e8f18fa2c61417718ce57c6ac4e548595c36f8`, Sell `0x6fe92e49220af1ca2ab49fcbb9c49cbfac119f573a735d1e8e354dfbec425feb`, and a second Buy `0xb6143170cb13f8902690adc250fee1c05037a908212f39a715769d31049f021e` committed and were checked against canonical block hashes.
- The independent collector scanned 53 canonical blocks, verified eight custody transitions and prepared a one-ATM withdrawal. The static signer loaded the unsigned review and checked its isolated market and executable. The review is `%LOCALAPPDATA%/Brant-P13C/accepted-recovery-1797079973331/review.json`. The regression signer was disposable and in-memory. Use a new owner-operated position for the real signing and submission check.
- Standard-lock browser regression covered account switching, disconnect, wrong network, stale state, and funding reservations with an injected UTXO Global provider. The standalone legacy wallet and registered-market tests passed. Founder-operated UTXO Global rejection, Buy and Sell still require acceptance.
- The isolated browser chooser listed JoyID. No passkey ceremony was run.

## Founder acceptance checklist

### UTXO Global signing boundary

**Verified on isolated CKB:** The installed extension opened the reviewed Buy and the founder rejected it. The reviewed input remained live and the node had no record of submission. Subsequent owner-approved signing returned a changed `cell_deps` list with the public Pudge secp dep group. Brant blocked the response before submission. Buy and Sell acceptance remain open.

The reviewed hash `0xdfb72c326c81e35898c950aa35347039b0256e3046574efbdb7bc479f1384135` matched both the replayed CCC 1.23.0 / UTXO Global adapter 1.2.6 provider request and the JSON copied from the installed wallet's prompt. The adapter prepared the expected 65-byte witness placeholder and preserved the proof and raw hash. The inspected extension 0.1.3.19 background takes its mixed-lock path for this request and calls its own full transaction signer with a public-testnet client. Replaying its secp dependency addition changes the hash and reproduces the reported dependency difference. The full signed response was not retained. The local boundary evidence file is `utxo-signing-boundary-1798365341951.json` with SHA-256 `ab88316fc24cdc5c2a0c74dee6af16b8105a66bb56cd3be10d30a5e76ca3ac1a`.

The inspected extension and adapter expose no supported custom CKB RPC plus witness-only signing route for this profile. CCC's `signOnlyTransaction` delegates to the same extension `signTransaction` entry point. Keep transaction identity and proof checks enforced and leave isolated UTXO Global trading unqualified until a supported wallet path preserves the reviewed raw bytes.

**Separate public candidate:** The legacy RVK route is the registered standard-secp Pudge profile. Read-only RPC confirmed the registered initialization is canonical and the public secp dependency is live. Use the bounded preview at `http://127.0.0.1:3157/market/pudge-xudt` with isolated mode, candidate atomic qualification and launch writes disabled. Check the disposable owner's live eligible funding and generate a fresh exact review before any separate public approval. Keep public evidence separate and preserve the existing WO2 recovery route.

**Legacy public Pudge Buy observed:** On the registered RVK market, the installed UTXO Global extension signed and submitted a 1 RVK Buy for 22 CKB plus a 0.01 CKB fee. The founder approved in the wallet. The prompt was opened for the rejection test and the founder approved before the separate review in chat, so this result does not satisfy the planned rejection and approval sequence. Transaction `0x834a388e258880dbb3f660701b71805e70f2fe9628237d25f09a431193fd41af` was independently verified canonical at block 23,523,955. Brant incorporated the execution and displayed the trade, 208 CKB reserve and 1987 RVK inventory. The owner's 28,086.81996596 CKB change cell was verified live. Local receipt `legacy-pudge-utxo-buy-834a388.json` has SHA-256 `e1519a73603197fd1fa0da31510bd49616096071a7ce0322c2423faf962c418a`. This receipt qualifies the observed legacy public Buy.

**Legacy public Pudge rejection and Sell verified:** The founder rejected the fresh 23.01 CKB Buy review `0xe5661e2526930fe7e19382863c7a0c89ceea27b7653855f42c71b1d283167223`. The browser reached the wallet, the node had no record of submission, and the prior Buy's change remained live. The founder separately approved the 1 RVK Sell reviewed at 22 CKB gross and a 0.01 CKB fee. Sell `0x61eb06cee3545fa1076289003d7da09ceffdba25b5baf34828930e0ee31d9fea` committed canonically at block 23,524,118. Independent capacity reconciliation verified 21.99 CKB net and a live return Cell. After reload, Brant showed the Sell in history and 0 RVK for the connected account. The CKB balance briefly showed unavailable and recovered on retry. Evidence is in `legacy-pudge-utxo-rejection-e5661e25.json` (SHA-256 `b5c218000ffd5b78f70a08037b9b49d49691f45d02a7137119b9dde14cc6fe15`) and `legacy-pudge-utxo-sell-61eb06ce.json` (SHA-256 `b6fad046e21623ddfe231fd66394aa317c1bc4198805a25570bb3cf898436e24`). This covers the legacy public Pudge trade flow. Isolated candidate UTXO Global signing and JoyID qualification remain open.

1. **UTXO Global.** Open the legacy RVK preview in desktop Chromium with a funded disposable standard-lock Pudge account. Record browser and wallet versions. Connect, check the displayed CKB account and balance, switch accounts and return, check wrong-network handling, then disconnect and reconnect. Review one Buy and reject it in the extension. Verify no new transaction or pending record. After separate approval for the exact public Buy, approve it in the wallet and wait for canonical reconciliation. Repeat the separate approval and reconciliation for one Sell. Record transaction hashes, amounts, fees, balances and entitlement. Reuse the WO2 exit evidence for the legacy recovery row.
2. **Isolated MetaMask.** Connect a disposable account in the isolated ATM preview and record its displayed `data1` CKB address and owner lock hash. Use isolated test capacity only. To fund it without a wallet key, configure the cloned node's block assembler to the displayed `data1` code hash and args, restart the cloned node with its existing spec and indexer, and generate blocks only after checking the exact genesis. Verify a live plain Cell under the wallet's full lock. One Cell of 250 CKB or more covers the small regression trades and the later withdrawal. A Buy requires the quote plus 63 CKB retained change and the 0.01 CKB fee. Reject one prompt, then separately approve a one-ATM Buy and a one-ATM Sell through Brant's exact review and MetaMask personal-sign prompt. After each approval, mine locally, verify its canonical receipt, reconcile the position, and check the account state after reload. Leave one ATM in custody for recovery by approving one fresh Buy if needed.
3. **Independent recovery.** Use the same isolated `data1` owner, a live plain Cell of at least 207.01 CKB, and the independently collected canonical history. Inspect destination, amount, root, change, fee and raw hash. Import the unsigned review in the static signer, connect MetaMask and individually approve its personal-sign prompt. Export the signed JSON. Submit only that exact review through the CLI after a separate owner decision and record the canonical withdrawal and reconciled position. Brant's app server can be stopped for the complete recovery check.
4. **JoyID.** Record chooser availability and, when separately proceeding with the real passkey ceremony, use a disposable P-256 main credential. Record the actual lock, network and browser before any signing. The recovered fixture admits the isolated OmniLock profile and standard secp, and this app integration provides no JoyID trade or recovery route. The retained historical JoyID binaries and live replacement hashes are documented in P1.3-B. Native acceptance still requires qualification of the exact JoyID executable set and the real main-key witness. Subkeys and BTC profiles are outside this acceptance session.

## Independent recovery commands

Use a new local evidence directory and the pinned native recovery verifier. Use the custody and token scripts from the canonical initialization and the connected user's full `data1` lock. The review CLI accepts public lock and transaction data.

```powershell
$cli = 'apps/trade-testnet/lib/v2-engine/pudge-recover.cjs'
$rpc = 'http://127.0.0.1:19234/'
$init = '0xe4980356eadc4de3fe6f42cea44e91c8fbaa4270a87b065b92fa078ddedc28af'
$env:ROVEKO_PROOF_BINARY = (Resolve-Path 'labs/trade-v2-token/gate2/browser-proof/target/release/trade-v2-recovery.exe').Path
node --experimental-strip-types $cli collect-blocks --node $rpc --init $init --owner $ownerHash --custody-lock custody.json --xudt-type token.json --out history.json --max-blocks 256
node --experimental-strip-types $cli prepare-withdrawal --node $rpc --bundle history.json --owner-lock owner.json --funding-outpoint $fundingOutpoint --out review.json
node --experimental-strip-types $cli submit-signed-withdrawal --node $rpc --bundle history.json --owner-lock owner.json --funding-outpoint $fundingOutpoint --signed signed.json --out receipt.json --mine
node --experimental-strip-types $cli verify-withdrawal --node $rpc --report receipt.json
```

The isolated static signer is built with `node exit-signer/build.cjs <new-output-dir> --isolated-omnilock` from `apps/trade-testnet` and served from that directory on `127.0.0.1:3153`. Its connection policy allows only the isolated CKB RPC. Run the final two commands after the exact signed review is available and the owner has approved submission. The CLI replays the bundle, rebuilds the review against live inputs, verifies the signature and estimates the CKB script before submission.
