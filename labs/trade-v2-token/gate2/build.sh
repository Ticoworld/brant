#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
zig="${ZIG_BIN:-$root/labs/rebuild/mechanisms/tools/python/ziglang/zig-x86_64-linux-0.14.1/zig}"
std="$root/labs/rebuild/mechanisms/deps/ckb-c-stdlib"
out="${TRADE_GATE2_BUILD_DIR:-$here/build}"
up="${TRADE_SECP_ROOT:-$root/labs/wo17c-offline/tools/ckb-system-scripts}"
mkdir -p "$out"
if [[ -n "${BRANT_ISOLATED_JOYID_ARCHIVE:-}" ]] &&
   [[ "${BRANT_ISOLATED_JOYID:-0}" == 1 || "${BRANT_PUDGE_JOYID_CANDIDATE:-0}" == 1 ]]; then
  archive="$BRANT_ISOLATED_JOYID_ARCHIVE"
  node - "$archive" <<'JS'
const fs=require('node:fs'), {createHash}=require('node:crypto'), {join}=require('node:path');
const root=process.argv[2], hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const manifest=fs.readFileSync(join(root,'sha256.json'));
if(hash(manifest)!=='a4a2a302bb853f30014760f1b56e3f74cc6d7484a3976f725730348afee3ab16')throw Error('Unexpected archive manifest');
const pins=JSON.parse(manifest);
for(const path of ['build/system-scripts.tar','build/secp256k1.tar','build/secp256k1-config.h']){
 if(hash(fs.readFileSync(join(root,path)))!==pins.find(row=>row.path===path)?.sha256)throw Error(`Unverified source archive: ${path}`);
}
JS
  up="$(mktemp -d "${out}/joyid-sources-XXXXXX")"
  tar -xf "$archive/build/system-scripts.tar" -C "$up"
  mkdir -p "$up/deps/secp256k1"
  tar -xf "$archive/build/secp256k1.tar" -C "$up/deps/secp256k1"
  (
    cd "$up/deps/secp256k1"
    bash autogen.sh
    ./configure --enable-module-recovery --enable-endomorphism --with-bignum=no --with-asm=no
    make src/ecmult_static_pre_context.h src/ecmult_static_context.h
    cp "$archive/build/secp256k1-config.h" src/libsecp256k1-config.h
  ) > "$out/joyid-secp-build.log" 2>&1 || {
    tail -n 40 "$out/joyid-secp-build.log" >&2
    exit 1
  }
else
  [[ "$(git -C "$up" rev-parse HEAD)" == 72eb92fca090700dcb398cd8cad8fbd8bad40355 ]]
  [[ "$(git -C "$up/deps/secp256k1" rev-parse HEAD)" == 3ffde18a060aaf4df5b81e7d88355f1e99874650 ]]
fi
flags=(-target riscv64-freestanding -mcpu=generic_rv64+m+c -O2 -nostdlib -fno-builtin -fdata-sections -ffunction-sections -I"$std" -I"$std/libc" -Wl,--gc-sections -Wl,-e,_start -Wl,--strip-all -Wl,--image-base=0x10000)
if [[ "${BRANT_WALLET_V1:-0}" == 1 ]]; then
  : "${TRADE_GATE2_BUILD_DIR:?use a separate wallet candidate build directory}"
  flags+=(-DBRANT_WALLET_V1)
fi
if [[ "${BRANT_PUDGE_JOYID_CANDIDATE:-0}" == 1 ]]; then
  [[ "${BRANT_WALLET_V1:-0}" == 1 && "${BRANT_ISOLATED_JOYID:-0}" != 1 ]] || { echo 'Pudge JoyID candidate requires the separate public wallet build' >&2; exit 1; }
  flags+=(-DBRANT_PUDGE_JOYID_CANDIDATE)
fi
if [[ "${BRANT_ISOLATED_JOYID:-0}" == 1 ]]; then
  [[ "${BRANT_WALLET_V1:-0}" == 1 ]] || { echo 'Isolated JoyID requires wallet policy' >&2; exit 1; }
  flags+=(-DBRANT_ISOLATED_JOYID)
  if [[ -n "${BRANT_ISOLATED_JOYID_PUDGE_SNAPSHOT:-}" ]]; then
    flags+=(-DBRANT_ISOLATED_JOYID_PUDGE_SNAPSHOT)
  fi
fi
"$zig" cc "${flags[@]}" -o "$out/custody_marker" "$root/labs/trade-v2-token/custody_marker.c"
"$zig" cc "${flags[@]}" -I"$root/labs/wo15-merkle-intent/r6/build" -I"$up/c" -I"$up/deps/secp256k1" -I"$up/deps/secp256k1/src" -o "$out/custody_smt" "$here/custody_smt.c"
TRADE_NATIVE_ROOT="$root/labs/rebuild/native" TRADE_GATE2_BUILD_DIR="$out" node "$here/gen_codes.cjs" > "$out/codes.h"
"$zig" cc "${flags[@]}" -I"$out" -o "$out/market_smt" "$here/market_smt.c"
"$zig" cc "${flags[@]}" -o "$out/marker_candidate" "$root/labs/wo16-launch-v2/marker_candidate.c"
"$zig" cc "${flags[@]}" -o "$out/owner_lineage_candidate" "$root/labs/wo16-launch-v2/owner_lineage_candidate.c"
sha256sum "$out"/{custody_marker,custody_smt,codes.h,market_smt,marker_candidate,owner_lineage_candidate}
