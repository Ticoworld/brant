# Phase 2.1 native market foundation

P2.1 starts from local baseline `dd978a16a9bb7f21ccec339ced88e685585949cb` on `codex/brant-phase-2`. Existing markets and historical receipts keep their original contract family. P1.4 continues on the dedicated JQT preview. Any new public deployment or owner-controlled Pudge transaction still requires specific approval.

## Checkpoints

1. Version the curve and its associated token amounts, custody balances, witnesses, assembly and replay. Preserve full xUDT precision and determine all CKB capacity changes in shannons.
2. Select and reserve live fragmented funding inputs directly. Derive outputs, occupied capacity, wallet change and network fees from the reviewed transaction.
3. Reuse authenticated CCC owner profiles across markets and qualify signing, rejection, account switching and recovery for each supported profile.
4. Bind bounded economic fee terms to the market. Account for fee rounding and sub-output amounts until each recipient can claim independently. Preserve reserve and inventory accounting for secondary liquidity.
5. Settle the combined lifecycle on an isolated native CKB chain, including realistic fractional trades, concurrent wallet attempts, restart and independent exits. Complete this checkpoint before P2.2 existing-token liquidity, P2.3 consumer and community functionality, and P2.4 public qualification.

## Fixed curve arithmetic checkpoint

**VERIFIED.** For sold raw units `x` and supply `S`, the C and TypeScript calculators agree on

```text
reserve(x) = floor(x * (linearReserve * S + quadraticReserve * x) / S²)
```

The two coefficients are shannons allocated over the entire sale. A gross quote is the difference between the before and after reserve values. Adjacent quotes telescope exactly, including across fractional units. The 41-byte candidate terms encode a one-byte format identifier, a 16-byte supply, and three 8-byte fields for linear reserve, quadratic reserve and capacity floor. Multibyte values use little-endian order. Terms require the fully sold reserve and floor, together, to fit inside a CKB capacity field.

The native probe committed on a fresh isolated CKB 0.210.0 node and agreed with TypeScript on 32 interior and boundary cases. The cases include a billion tokens with 18 decimals and the full unsigned 128-bit token range. The spending transaction was `0xacc823a1276a0d6feea6b6b22ae0e13a574c311fdbb38b41576f5cb22a45660c` and used 224,873 cycles. The TypeScript fixed-curve and legacy Gate 2 curve tests both passed.

**UNIMPLEMENTED at this checkpoint.** Phase 2 market launch, buy, sell, and custody settlement still need to consume the new math and wire format. The probe measures arithmetic, so its cycle count is only for that check. Decide the minimum payable trade from capacity and fee accounting during integration.

## Custody proof checkpoint

**VERIFIED.** The Phase 2 proof generator emits `B2SM` witnesses. The 32-byte leaf holds a 16-byte balance, an 8-byte revision, a 1-byte status and 7 reserved zero bytes. The 48-byte custody state holds a 16-byte asset amount and a 32-byte SMT root. The proof generator and CKB-VM verifier use the existing pinned Nervos SMT library with a Phase 2 owner-key domain. They reconcile entitlement totals without a signed delta or a temporary overflow during transfers.

The isolated CKB probe committed initialization, a two-owner transfer and a withdrawal proof using the full unsigned 128-bit supply. The TypeScript leaf and state codecs matched the Rust proof output byte for byte. The three transactions authenticated proof data in the probe. They did not move market xUDT cells or qualify an independent market exit. All eight Rust tests passed, including the Gate 2 regressions.

## Reproduce the arithmetic check

Run the TypeScript tests from the repository root with Node.js 24.

```sh
node --experimental-strip-types apps/trade-testnet/tests/fixed-curve.mts
node --experimental-strip-types apps/trade-testnet/tests/v2-curve.mts
```

Use Clang 18 with RV64 support and an ELF LLD linker. Run the native harness in Linux or WSL with the existing lab dependencies and CKB executable installed.

```sh
out=$(mktemp -d)
src=labs/trade-v2-token/phase2
std=labs/rebuild/mechanisms/deps/ckb-c-stdlib
clang --target=riscv64-unknown-elf -march=rv64imc -mabi=lp64 -O2 \
  -ffreestanding -fno-builtin -ffunction-sections -fdata-sections \
  -c "$src/fixed_curve.c" -o "$out/fixed_curve.o"
clang --target=riscv64-unknown-elf -march=rv64imc -mabi=lp64 -O2 \
  -ffreestanding -fno-builtin -ffunction-sections -fdata-sections \
  -I"$std" -I"$std/libc" -c "$src/fixed_curve_probe.c" -o "$out/fixed_curve_probe.o"
ld.lld -m elf64lriscv --gc-sections -e _start --strip-all --image-base=0x10000 \
  -o "$out/fixed_curve_probe" "$out/fixed_curve_probe.o" "$out/fixed_curve.o"
node --experimental-strip-types "$src/qualify-fixed-curve.mjs" "$out/fixed_curve_probe"
```

Pass the pinned SMT tool as the second argument to include the custody checks.

```sh
cargo build --locked --target-dir "$out/rust" \
  --manifest-path labs/trade-v2-token/gate2/smt-tools/Cargo.toml
node --experimental-strip-types "$src/qualify-fixed-curve.mjs" \
  "$out/fixed_curve_probe" "$out/rust/debug/trade-v2-smt-tools"
```
