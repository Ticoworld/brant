# P1.3 execution checkpoint — 2026-12-20

**Status** PARTIAL. This checkpoint records executable verification from the authoritative checkout at `01af767d3d7b9f607aec4480e468f9cbffb98871`. It does not close founder-operated wallet acceptance.

## Verified in this checkout

- `npm run typecheck` passed in `apps/trade-testnet`.
- `npm run build` passed with Next.js 16.4.5, TypeScript 5.9.3, and the checked-in dependency lockfile.
- Pudge accounting and metadata checks passed.
- Gate 2 curve arithmetic checks passed.
- Gate 2 unsigned transition layout checks passed.
- Separate-market, custody-lineage and indexed-market-lineage checks passed.
- Production fixture endpoint gates passed.
- Concurrent-buy replay passed with canonical fixture receipt `0x5fd1f2741247ad4c1e1a4da6d5ee88e7f60a90ce51416630370e7a9bdc4b2460` at block 28.
- Market-service recovery passed cold load, process restart, checkpoint successor recovery and stale-anchor rejection. The test also rejected a replacement history that omitted the orphaned sell.
- The retained isolated P1.3-B archive remains checksummed at `C:\Users\timot\Desktop\2026\CKB\Brant_Archive\external-records\p1.3-b-20261212\sha256.json`.
- A fresh isolated CKB 0.210.0 chain was recreated from the retained executable set. The durable native run completed mixed OmniLock/secp batch Buy, OmniLock Buy, OmniLock Sell, exact-code republication and OmniLock withdrawal. Fresh evidence is under `labs/trade-v2-token/gate2/evidence/native-1797785013174`.
- The independent collector reconstructed five canonical custody transitions from 24 blocks on a separate fresh run. A standard-secp owner with eight tokens produced an unsigned withdrawal review after live funding, canonical root and occupied-capacity checks. The review is under `apps/trade-testnet/evidence/p13c-secp-1797785013174/review.json`.

## Wallet qualification matrix

| Profile | Current result | Evidence boundary | Remaining gate |
| --- | --- | --- | --- |
| UTXO Global CKB standard secp | **PARTIAL** | WO2 public independent exit and local connector regression are retained. | Real installed extension connection, account switch, disconnect, wrong-network handling, rejected Buy, approved Buy and approved Sell in the current Brant build. |
| MetaMask `data1` OmniLock | **PARTIAL** | Isolated application regression exercised the EIP-6963 path with rejected Buy, mixed OmniLock/secp settlement, reload and an unsigned independent withdrawal review. The `data1` lock and standard CCC type-hash identity are distinct. | Real MetaMask extension prompts, fresh owner-operated Buy and Sell, reconciliation after reload and owner-approved independent withdrawal with Brant stopped. |
| JoyID P-256 main key | **UNQUALIFIED** | Host policy checks enforce the exact testnet JoyID type, pinned dependency data hashes, main-key witness mode `01`, and reject subkey mode `02` for this profile. Current CCC documentation identifies JoyID as a WebAuthn signer with a 1000-byte witness placeholder. | Real passkey ceremony, executable provenance check against the current official deployment, native transaction construction, Buy, Sell, mixed-wallet settlement and independent recovery. |
| BTC OmniLock profiles | **UNSUPPORTED** | The candidate policy rejects BTC identities and does not implement the required address-to-public-key and compact-signature admission path. | Separate profile qualification is required before any support claim. |

## Current official dependency references

- CCC signer model and JoyID signer type are documented in the [CCC signer documentation](https://docs.ckbccc.com/en/docs/concepts/signer).
- CCC's JoyID integration and dependency package are documented in the [CCC JoyID package guide](https://docs.ckbccc.com/en/docs/packages/wallet-integrations/joy-id).
- CCC's UTXO Global CKB signer and account-change lifecycle are documented in the [CCC UTXO Global guide](https://docs.ckbccc.com/en/docs/packages/wallet-integrations/utxo-global).
- JoyID's official smart-contract page specifies the P-256 main-key and subkey witness modes, current testnet deployment and error codes. See the [JoyID smart-contract documentation](https://docs.joyid.dev/guide/ckb/smart-contract).

The current executable dependency set is `@ckb-ccc/connector-react` 2.2.2, `@ckb-ccc/core` 1.23.0, `@ckb-ccc/eip6963` 1.1.15 and `@ckb-ccc/utxo-global` 1.2.6 from `apps/trade-testnet/package-lock.json`. The checkout does not declare `@ckb-ccc/joy-id` as a direct dependency. The connector bundle may include JoyID support, but a real JoyID lifecycle has not been verified and is not published as supported.

## Blocked acceptance gates

- No isolated CKB node was running on `127.0.0.1:19234` during this checkpoint. The real browser rejection test therefore stopped before opening a wallet prompt.
- No extension or passkey approval was requested or simulated as founder acceptance.
- No public Pudge transaction, deployment, funding, or Railway action was performed.
- P1.3 remains open until the owner-operated UTXO Global and MetaMask rows are completed and the JoyID row has a real native lifecycle or is explicitly excluded from the supported matrix.

The recovery CLI now admits any isolated owner with the pinned OmniLock executable hash and exact normal-mode args after checking the local isolated genesis. The historical P1.3-B initialization and executable outpoint remain the defaults for backward compatibility. A recreated chain can supply its reviewed executable outpoint explicitly.
