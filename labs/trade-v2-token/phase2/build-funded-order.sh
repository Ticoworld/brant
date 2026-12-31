#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
std="$here/../../rebuild/mechanisms/deps/ckb-c-stdlib"
out="${1:?pass a fresh build directory}"
mkdir -p "$out"
[[ ! -e "$out/funded_order" ]]

"${CLANG_BIN:-clang}" --target=riscv64-unknown-elf -march=rv64imc -mabi=lp64 -O2 \
  -ffreestanding -fno-builtin -ffunction-sections -fdata-sections \
  -I"$std" -I"$std/libc" -c "$here/funded_order.c" -o "$out/funded_order.o"
"${LLD_BIN:-ld.lld}" -m elf64lriscv --gc-sections -e _start --strip-all --image-base=0x10000 \
  -o "$out/funded_order" "$out/funded_order.o"
sha256sum "$out/funded_order"
