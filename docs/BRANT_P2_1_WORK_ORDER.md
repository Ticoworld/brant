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

The probe cycle count measures the reserve calculation. The settlement checkpoint below records transaction-wide cycle counts.

## Custody proof checkpoint

**VERIFIED.** The Phase 2 proof generator emits `B2SM` witnesses. The 32-byte leaf holds a 16-byte balance, an 8-byte revision, a 1-byte status and 7 reserved zero bytes. The 48-byte custody state holds a 16-byte asset amount and a 32-byte SMT root. The proof generator and CKB-VM verifier use the existing pinned Nervos SMT library with a Phase 2 owner-key domain. They reconcile entitlement totals without a signed delta or a temporary overflow during transfers.

The isolated CKB probe committed initialization, a two-owner transfer and a withdrawal proof using the full unsigned 128-bit supply. The TypeScript leaf and state codecs matched the Rust proof output byte for byte. The three transactions authenticated proof data in the probe. They did not move market xUDT cells or qualify an independent market exit. All eight Rust tests passed, including the Gate 2 regressions.

## Native market settlement checkpoint

**VERIFIED.** A one-billion-token xUDT market with 18 decimal places launched under the candidate's one-use enhanced-owner initializer on an isolated CKB node. The initializer bound issuance to its creator input, verified the initial purchase proof, and created separate market and custody Type IDs. A single trade spent two 75 CKB plain cells. Each fragment alone was insufficient for that Buy, its fee and change capacity. The same wallet sold a fractional quantity and withdrew its remaining entitlement using native xUDT outputs. The run read the final inventory, custody and wallet token cells directly from CKB and reconciled all tokens.

| Operation | Committed transaction | Cycles |
| --- | --- | ---: |
| Atomic launch and creator purchase | `0x3be2bbab1954ed4e039ec8e5cad0de139fe3153db00283a38c2953dfe70cbc75` | 3,968,769 |
| Buy using two fragments | `0x8d794025cfce5238acc79f0aa3d6a34d618ed548e491e45974ae06ccdbcfc109` | 4,037,586 |
| Fractional Sell | `0xa336be8086182084dda0dd19c4e514de0c895f0a0d5f36b194115498d3d026fe` | 4,057,506 |
| Withdrawal | `0xf38f745cd91fe3b517aac17db17c3dbf4f5226b588750a897e74f9b770ef077c` | 2,983,485 |

**VERIFIED follow-up.** An indexed Buy selected two live fragments and a Sell selected the resulting change cell. The planner refused to proceed while a required fragment was reserved and refused the existing review after that reservation reappeared. The signed trade size matched the reviewed fee at the isolated node's minimum fee rate. After restarting CKB, the recovery path followed both Type ID pairs from the known initialization, replayed confirmed custody proofs, generated a withdrawal proof and settled the exit using only CKB RPC and the pinned proof tool. The final replay verified the trader's zero balance and third custody revision.

The follow-up's native Buy was `0x6772c6657e7234ec9fb77e4603d5c44e95226d79398e9428b870b6fad87c83c6`. Its Sell was `0x6b9335f50d0b88536a12b1e5c6098dded52eeee1b0905c13a23c7c04641f6d61`. Its withdrawal was `0x339d18bf7cd7bec6151785600373ea47727415e3c616d7354138a2c31625ae82`.

**VERIFIED CCC and reservation follow-up.** The standard CCC signer approved a fragmented Buy through the exchange wallet review flow. Both reserved inputs persisted across a SQLite reopen after the attempt was marked submitted. Canonical inclusion released the group. The transaction was `0x79de527bf9dd334e86d4f0eb690b7a0ee7f2e23df1219a8914c368e600d836b1`.

## Fee and wallet checkpoint

**VERIFIED.** The candidate accepts fee-free launches and configurable launch fees through 100 basis points. It binds up to four recipient lock hashes and their weights in the market terms. Sub-shannon fractions carry forward, every collected shannon goes to a recipient, and each recipient can claim independently with their own wallet. A claim can include dust by merging it into wallet change. The market separately verifies the curve reserve, the occupied capacity floor, and the accrued recipient balances.

The combined 75 basis-point fixture committed two independent fee claims, including a one-shannon claim. Recovery verified that the claims left the available curve reserve unchanged. In the mixed-wallet run the two network fees were 2,545 and 2,493 shannons at 1,000 shannons per kilobyte. The launch, Buy and Sell together accrued 44,184,517 shannons in market fees before claims. These are isolated measurements.

The launch fee cap admits lower tiers such as the published 30 basis-point Uniswap v3 tier. P2.2 still needs executable quotes and actual available depth to compare total trader cost, and independent liquidity providers to qualify secondary markets. Wallet withdrawals provide transferable xUDT for that next stage. [Uniswap v3 fee tiers](https://support.uniswap.org/hc/en-us/articles/20904283758349-What-are-fee-tiers)

**VERIFIED.** Standard secp and pinned OmniLock each prepared and signed a Buy from the same live state using different wallet funding. CKB committed one fill, then committed the other wallet's freshly quoted trade. Canonical replay verified both owners' allocations. An isolated JoyID software fixture settled a two-input Buy, a Sell and an independent two-input withdrawal against pinned native dependencies. The browser and public-wallet acceptance boundary remains open.

The final combined run committed the winning trade at `0x743d197e4f3ea5669a75750e860e69e3d48d8f59dbbd9ab04051e5492d2813b6` and the refreshed fill at `0xe68b952b95ca517f61ec5fa088fdc6e0b252fb4a5f2cbdda5e40026b823c9caf`. The JoyID fixture withdrawal committed at `0xfdebbad2103a9f8903151aa5ea564ef91887e88c8be5169dbad2f932f318d7b1`.

**VERIFIED GitHub and Railway.** GitHub `main` fast-forwarded to the validated baseline. Phase 2 changes go to their development branch. The legacy production source displayed auto-deploy disabled on `main`. The dedicated JQT preview had no GitHub source and retained a successful deployment and healthy public endpoint after synchronization.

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

To run the actual market settlement as well, build the candidate contracts into a fresh directory.

```sh
bash "$src/build-candidate.sh" "$out/market"
BRANT_PHASE2_MARKET_BUILD="$out/market" node --experimental-strip-types \
  "$src/qualify-fixed-curve.mjs" "$out/market/fixed_curve_probe" "$out/rust/debug/trade-v2-smt-tools"
```

Set `BRANT_PHASE2_WITH_FEES=1` to exercise fees and claims. Set `BRANT_TEST_OMNI_BINARY` to the retained, hash-checked P1.3 executable for the mixed-profile test. To include JoyID, build with `BRANT_PHASE2_ISOLATED_JOYID=1` and set `BRANT_ISOLATED_JOYID_ARCHIVE` to the retained P1.3 archive for the run. Set `BRANT_PHASE2_EVIDENCE_ROOT` to a private persistent directory to retain raw receipts and the isolated node log.
