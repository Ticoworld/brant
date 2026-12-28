# P1.3 isolated startup

Use a fresh private CKB node and the retained `durable-omni` executable directory. Generate the runtime fixture from the live chain before starting Brant.

```powershell
node apps/trade-testnet/scripts/prepare-p13c-isolated.mjs `
  --rpc http://127.0.0.1:19234/ `
  --genesis <genesis-hash> `
  --init <initialization-transaction> `
  --omnilock-code <republished-omnilock-code-transaction> `
  --out $env:LOCALAPPDATA/Brant-P13C/isolated-live.json
```

The generator verifies the local genesis, committed initialization hash, every pinned executable data hash and every distinct dependency outpoint. The application must run with `BRANT_ISOLATED_TEST=1`, `NEXT_PUBLIC_BRANT_ISOLATED_TEST=1`, `BRANT_ISOLATED_OMNI=1`, `BRANT_ISOLATED_CONFIG` set to the generated file and `BRANT_ATOMIC_PUDGE_QUALIFICATION=0`.

Readiness requires a successful `/api/markets/catalog`, a market route showing the configured metadata, a verified chain check, live reserve and inventory values, and a review form whose network identity matches the generated genesis. The standalone exit signer must be built with `node apps/trade-testnet/exit-signer/build.cjs <output> --isolated-omnilock` and served only against `http://127.0.0.1:19234`.

## JoyID dependency preflight

Run the following with the trusted isolated node config and a new report path.

```powershell
node --experimental-strip-types apps/trade-testnet/scripts/verify-p13c-joyid-dependencies.mjs <isolated-config.json> <new-report.json>
```

The command resolves the five exact JoyID Type IDs through the isolated indexer, verifies canonical commitment and live executable hashes, and writes the verified outpoints. It fails if any dependency is missing, ambiguous or changed. The current isolated OmniLock fixture lacks the primary JoyID Type ID. Publishing the archived bytes in a new ordinary code Cell does not recreate the original Type ID, which CKB derives from the creation transaction's first input and output index. A successful preflight is required before enabling JoyID transaction or independent recovery construction. It does not establish passkey signing or settlement.
## JoyID main-key native fixture

The JoyID fixture uses a fresh isolated CKB database. Leave the existing OmniLock and Pudge previews running on their own ports. The fixture adds the five archived JoyID executables as native Type ID system cells before the Brant executables. The archive manifest and file SHA-256 values are checked during construction. Preflight resolves each code from the new genesis and checks the Type ID, executable hash, canonical transaction, live outpoint and synchronized indexer. The isolated candidate separately compares all five Type IDs and executable hashes in the contract. The ordinary wallet candidate retains the public Pudge pins.

Run in WSL from the repository root with the archived Clang wrapper, Clang 18, the pinned LLD, Node with TypeScript stripping, the local CKB binary, and the existing native Rust and Node dependencies. Use an unused RPC and P2P port pair and a fresh build directory.

```bash
export BRANT_ISOLATED_JOYID_ARCHIVE="$(realpath ../Brant_Archive/external-records/p1.3-b-20261212)"
export BRANT_WALLET_V1=1 BRANT_ISOLATED_JOYID=1
export LLD_BIN="$HOME/.rustup/toolchains/1.98.1-x86_64-unknown-linux-gnu/lib/rustlib/x86_64-unknown-linux-gnu/bin/gcc-ld/ld.lld"
export TRADE_GATE2_CHAIN_ROOT="$HOME/.local/share/brant-p13c-chains"
mkdir -p "$TRADE_GATE2_CHAIN_ROOT"
export TRADE_GATE2_BUILD_DIR="$(mktemp -d "$TRADE_GATE2_CHAIN_ROOT/joyid-build-XXXXXX")"
export ZIG_BIN="$TRADE_GATE2_BUILD_DIR/zig-compat"
sed "s|/tmp/brant-p13-tools/ld.lld|$LLD_BIN|g" "$BRANT_ISOLATED_JOYID_ARCHIVE/build/zig-compat" > "$ZIG_BIN"
chmod +x "$ZIG_BIN"
bash labs/trade-v2-token/gate2/atomic-v2/build.sh

export TRADE_NATIVE_ROOT="$PWD/labs/rebuild/native"
export TRADE_NATIVE_RPC_PORT=19374 TRADE_NATIVE_P2P_PORT=19375
export TRADE_GATE2_OWNER_TARGET=3 TRADE_ATOMIC_INITIALIZER=1 TRADE_KEEP_NATIVE_NODE=1
export TRADE_SHARED_LAUNCH_MODULE="$PWD/apps/trade-testnet/tests/isolated-joyid-native.mjs"
node --experimental-strip-types labs/trade-v2-token/gate2/run.cjs
```

The runner holds its separate RPC node open after the test. The database path and pre/post-restart node identity are recorded in `isolated-joyid-native.json`. To reopen that database, use the same CKB executable and `ckb run -C <retained-chain-directory> --ba-advanced --indexer`. Start only one process per database.

**Verified with a simulated credential.** The native scenario funded a temporary P-256 main-key lock with 500 CKB. The shared review guard propagated simulated rejection and left the reviewed inputs live. The native node rejected a changed proof witness and a freshly signed transaction with a missing JoyID dependency. The Buy acquired 2 ATM and the Sell returned 1 ATM. After restarting the node, canonical reconciliation confirmed the Sell and checked each live output. Independent node RPC submitted the withdrawal with no Brant web service serving the fixture. The remaining 1 ATM moved into the wallet's xUDT cell.

The evidence is in [native-1798419413683](../labs/trade-v2-token/gate2/evidence/native-1798419413683). The summary SHA-256 is `7f6587384de8fe188852bfcb2443952b67df428b85f51427d33303629d2db62a`. The retained node uses port 19364, genesis `0x95ac1938b592b43adca7ec876a9ffa10ab82ca28ad079c50be6beca281ef3fff` and WSL database `~/.local/share/brant-p13c-chains/trade-gate2-RDQyyg/chain`.

**Hosted JoyID connection.** The installed CCC JoyID raw-transaction signer selects its witness group by matching inputs against the hosted provider's connected address. The isolated lock has the same main-key args and a different Type ID, so the stock route skips that input. The isolated connection check binds the hosted P-256 public key to the derived local address. Native tests cover software assertions for both profiles, including rejection of a stale challenge before CKB sees it. The hosted message-signing experiment was blocked by JoyID's transaction protection and has been removed from the preview.

**Separate public Pudge assessment.** A read-only replay resolved all five live CCC dependency cells and checked their canonical publication. The primary lock now hashes to `0x7821abbf9119f9accc9ba81c4f5d90b69afc4efeaf5886ecf31b2198b10806b7` and the first auxiliary executable hashes to `0x497beeb6346d53dc7217231e7de9749a1e163973e1227976117c3ebea82ae9e8`. Both differ from the current candidate pins. The remaining three match. The protected runtime report is `joyid-pudge-readonly-1798419419927.json`, SHA-256 `797456aa5234397cf80c24124147a120fdd293b0ca41a1144ab1b0ccb6b99490`. The two replacements require behavioral qualification before any public profile change.

### Pudge snapshot behavioral qualification

The separate experimental build uses the same five local Type IDs and pins the verified snapshot bytes. Set `BRANT_ISOLATED_JOYID_PUDGE_SNAPSHOT` to the captured directory before both building and running the native fixture. Use a fresh build directory, chain database and port pair. The snapshot files and canonical publication manifest are retained in `%LOCALAPPDATA%\Brant-P13C\joyid-pudge-executables-I2oEik`. The manifest SHA-256 is `41d2fbb4625126730ee31af1c445ecd74246f1a600b7936a58c125366cf6a871`. The default candidate rejected the snapshot executable contents during preflight.

[Snapshot native receipts](../labs/trade-v2-token/gate2/evidence/native-1798421123008/isolated-joyid-native.json) verify a 500 CKB funding transfer, simulated rejection, Buy, Sell, restart reconciliation and backend-off withdrawal. The summary SHA-256 is `d82b379805bc0cb188c2299e0361e4f5becd352f8304da445d8a1d8a8206031b`. The live isolated snapshot node uses port 19404 and WSL database `~/.local/share/brant-p13c-chains/trade-gate2-NAzLFw/chain`. This qualifies the snapshot bytes for the exercised isolated main-key lifecycle. Public Pudge approval, deployment, live settlement and browser recovery remain open.

### Real JoyID connection checkpoint

The archived-binary assertion adapter passed the same lifecycle in [native-1798420670965](../labs/trade-v2-token/gate2/evidence/native-1798420670965/isolated-joyid-native.json), SHA-256 `2d00ced2198282916cee01b0d31bc960531bb8fd705c7a2cb552e9aa0078a7db`. This node uses port 19394 and WSL database `~/.local/share/brant-p13c-chains/trade-gate2-8hplGi/chain`. The connection page rechecks the isolated dependencies and the canonical market initialization at startup. Chromium opened JoyID Testnet's hosted authentication screen from this page. The next owner interaction is connection of a disposable Testnet main-key credential. The page records the verified public identity for preparing the first trade review and does not request transaction signing or submission.

```powershell
$bundle = Join-Path $env:LOCALAPPDATA 'Brant-P13C\joyid-connect-a006e207'
$report = 'labs/trade-v2-token/gate2/evidence/native-1798420670965/isolated-joyid-native.json'
node apps/trade-testnet/exit-signer/build.cjs $bundle --isolated-joyid-connection
node --experimental-strip-types apps/trade-testnet/scripts/serve-isolated-joyid-connection.mjs $bundle $report 19394 3164
```

The real JoyID Testnet main key connected and the server recorded its derived isolated address. The isolated fixture sponsor funded one live 500 CKB cell in transaction `0xd25b70ecd8a8b1fa164fcfc3e1842037aecc042f03960ad1f0c4ca4fae932500`. The prepared Buy was 2 ATM for 40 CKB plus a 0.01 CKB fee, transaction `0x04f6bf5f167037430c36896dd489b5c12dd31e2c7ecb6e135f9d2e0d08605f43`. The hosted popup rejected the transaction digest presented through message signing because the message could authorize an asset transfer. The node reported the Buy as unknown, the funding cell was still live, and no signed review was saved. This was a provider safety rejection. The preview retains the review for evidence and offers no approval action.

The real passkey trade and recovery path now requires a supported JoyID transaction signer that recognizes the transaction's actual owner lock and dependencies. Public Pudge acceptance would require the separately qualified executable profile, a matching deployed candidate and explicit deployment and transaction authorization. The isolated snapshot tests establish native behavior for those executable bytes. They provide no public settlement or wallet acceptance evidence.
