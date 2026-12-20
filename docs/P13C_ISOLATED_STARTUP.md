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
