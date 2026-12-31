#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
std="$here/../../rebuild/mechanisms/deps/ckb-c-stdlib"
out="${1:?pass a fresh build directory}"
mkdir -p "$out"
[[ ! -e "$out/funded_order" ]]
[[ ! -e "$out/maker_vault" ]]
[[ ! -e "$out/community_registration" ]]

for contract in funded_order maker_vault community_registration; do
  "${CLANG_BIN:-clang}" --target=riscv64-unknown-elf -march=rv64imc -mabi=lp64 "${BRANT_ORDER_OPT:--O2}" \
    -ffreestanding -fno-builtin -ffunction-sections -fdata-sections \
    -I"$std" -I"$std/libc" -c "$here/$contract.c" -o "$out/$contract.o"
  "${LLD_BIN:-ld.lld}" -m elf64lriscv --gc-sections -e _start --strip-all --image-base=0x10000 \
    -o "$out/$contract" "$out/$contract.o"
  sha256sum "$out/$contract"
done
