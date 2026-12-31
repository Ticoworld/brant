#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
std="$here/../../rebuild/mechanisms/deps/ckb-c-stdlib"
out="${1:?pass a fresh build directory}"
mkdir -p "$out"
[[ ! -e "$out/funded_order" ]]
[[ ! -e "$out/maker_vault" ]]
[[ ! -e "$out/community_registration" ]]
[[ ! -e "$out/fee_collector" ]]

compile_contract() {
  local source="$1" target="$2"
  shift 2
  "${CLANG_BIN:-clang}" --target=riscv64-unknown-elf -march=rv64imc -mabi=lp64 "${BRANT_ORDER_OPT:--O2}" \
    -ffreestanding -fno-builtin -ffunction-sections -fdata-sections \
    -I"$std" -I"$std/libc" -I"$out" "$@" -c "$here/$source.c" -o "$out/$target.o"
  "${LLD_BIN:-ld.lld}" -m elf64lriscv --gc-sections -e _start --strip-all --image-base=0x10000 \
    -o "$out/$target" "$out/$target.o"
  sha256sum "$out/$target"
}

for contract in funded_order maker_vault community_registration fee_collector; do
  compile_contract "$contract" "$contract"
done

if [[ -n "${BRANT_FEE_PLATFORM_LOCK_HASH:-}" ]]; then
  node - "$here" "$out" <<'JS'
const { readFileSync, writeFileSync } = require('node:fs');
const { b, hash } = require(process.argv[2] + '/../../rebuild/native/src/lib.cjs');
const out = process.argv[3];
const owner = process.env.BRANT_FEE_PLATFORM_LOCK_HASH;
if (!/^0x[0-9a-f]{64}$/.test(owner)) throw Error('Invalid fee recipient lock hash');
const pins = { FEE_COLLECTOR_CODE: hash(readFileSync(out + '/fee_collector')),
  COMMUNITY_REGISTRATION_CODE: hash(readFileSync(out + '/community_registration')), PLATFORM_BENEFICIARY: owner };
writeFileSync(out + '/fee_candidate_pins.h', 'enum { FEE_RATE = 30, COMMUNITY_SHARE = 2000 };\n' +
  Object.entries(pins).map(([name, value]) => `static const uint8_t ${name}[32] = {${[...b(value)].join(',')}};`).join('\n'));
JS
  compile_contract funded_order funded_order_fee -DBRANT_COLLECTOR_FEES
  compile_contract maker_vault maker_vault_fee -DBRANT_COLLECTOR_FEES
fi
