#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
std="$root/labs/rebuild/mechanisms/deps/ckb-c-stdlib"
out="${1:?pass a fresh build directory}"
mkdir -p "$out"
out="$(cd "$out" && pwd)"
for artifact in fixed_curve_probe market_lock custody_lock market_initializer; do
  [[ ! -e "$out/$artifact" ]] || { echo "Choose a fresh candidate build directory" >&2; exit 1; }
done

clang="${CLANG_BIN:-clang}"
lld="${LLD_BIN:-ld.lld}"
flags=(--target=riscv64-unknown-elf -march=rv64imc -mabi=lp64 -O2
  -ffreestanding -fno-builtin -ffunction-sections -fdata-sections)
profiles=(-DBRANT_WALLET_V1)
if [[ -n "${BRANT_PHASE22_LAUNCH_FEE_PINS:-}" ]]; then
  profiles+=(-DBRANT_COLLECTOR_FEES -I"$BRANT_PHASE22_LAUNCH_FEE_PINS")
fi
if [[ "${BRANT_PHASE2_ISOLATED_JOYID:-0}" == 1 ]]; then
  profiles+=(-DBRANT_ISOLATED_JOYID)
fi
if [[ "${BRANT_PHASE2_PUDGE_JOYID:-0}" == 1 ]]; then
  profiles+=(-DBRANT_PUDGE_JOYID_CANDIDATE)
fi

compile_ckb() {
  "$clang" "${flags[@]}" -I"$std" -I"$std/libc" -I"$out" "${profiles[@]}" \
    -c "$here/$1.c" -o "$out/$1.o"
}

link_ckb() {
  local name="$1"
  shift
  "$lld" -m elf64lriscv --gc-sections -e _start --strip-all --image-base=0x10000 \
    -o "$out/$name" "$out/$name.o" "$@"
}

"$clang" "${flags[@]}" -c "$here/fixed_curve.c" -o "$out/fixed_curve.o"
compile_ckb custody_lock
link_ckb custody_lock
update_code_pins() {
node - "$root" "$out" "$@" <<'JS'
const [root, out] = process.argv.slice(2);
const { readFileSync, writeFileSync } = require('node:fs');
const { b, hash } = require(root + '/labs/rebuild/native/src/lib.cjs');
const pins = process.argv.slice(4).map(name => {
  const digest = b(hash(readFileSync(out + '/' + name + '_lock')));
  return 'static const uint8_t BRANT_PHASE2_' + name.toUpperCase() + '_CODE[32] = {' + [...digest].join(', ') + '};\n';
});
writeFileSync(out + '/phase2_codes.h',
  pins.join(''));
JS
}
update_code_pins custody
compile_ckb market_lock
link_ckb market_lock "$out/fixed_curve.o"
update_code_pins custody market
"$clang" "${flags[@]}" -fPIC -fvisibility=hidden -DCKB_NO_ENTRY_GP "${profiles[@]}" \
  -I"$std" -I"$std/libc" -I"$out" -c "$here/market_initializer.c" -o "$out/market_initializer.o"
"$clang" "${flags[@]}" -fPIC -fvisibility=hidden -c "$here/fixed_curve.c" -o "$out/fixed_curve_pic.o"
"$lld" -m elf64lriscv -shared -Bsymbolic --hash-style=sysv --strip-all -z max-page-size=4096 \
  -T "$root/labs/wo16-launch-v2/owner-control/link.ld" -o "$out/market_initializer" \
  "$out/market_initializer.o" "$out/fixed_curve_pic.o"
compile_ckb fixed_curve_probe
link_ckb fixed_curve_probe "$out/fixed_curve.o"
sha256sum "$out/"{fixed_curve_probe,market_lock,custody_lock,market_initializer}
