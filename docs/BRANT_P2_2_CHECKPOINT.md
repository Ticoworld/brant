# Brant P2.2 funded orders checkpoint

**PARTIAL.** The isolated candidate starts from `6c105050f8cad5f41b9d1a4fc128fd019b60be0a` on `codex/brant-phase-2`. The order contract is a separate data1 code cell. The existing P2.1 market contract is used by the regression harness. P2.3 remains gated on P2.2 acceptance.

## Current candidate with maker proceeds retained through partial fills

**VERIFIED on isolated CKB.** A partial ask increases its own successor capacity by the exact earned CKB. A partial bid puts its earned tokens into its own typed successor while reducing capacity by the exact gross paid to the taker. The current candidate uses a dedicated maker payment receipt on a full fill. Maker cancellation of a partial order recovers the unfilled principal and retained proceeds. The native tests recovered earned CKB from a partial ask and 0.1 token from a partial bid. Both disjoint fills committed in one block, and one cancellation won its race against a fill. Both test runs repeated the native payment-recipient, successor-capacity, token-conservation and unauthorized-cancellation rejections.

**VERIFIED capital result.** The 0.6-token partial ask and 0.5-token full bid required zero taker-funded maker-receipt capacity, down from 115.69230768 CKB combined in the first checkpoint. The configured bid deposit increased from 187 CKB to 268 CKB so a typed partial successor can hold proceeds. The ask deposit remains 268 CKB. Those deposits are maker capital with an independent exit. The taker still funds their own output occupancy and network fees. A maker may choose a smaller bid deposit and the builder checks whether the quoted successor can actually occupy a Cell at that deposit.

Current order code hash `0xa148deffd5c6c69108dca3db7ab4496a29bd30ea339257b4e0a2e64fc0d23f9c`, executable SHA-256 `545172b7185002025bc43030363277d1f89449153e2c4562f56114e3b9230469`. The earlier candidate and measurements below remain as the comparison baseline.

| Fixture | Operation | Canonical transaction | Signed bytes | Estimated cycles |
| --- | --- | --- | ---: | ---: |
| sUDT and Brant xUDT, secp/OmniLock | Two-order sweep | `0x9769da4f5c0f6d01fb5b3b716b78ddb97722208baeedf68eff66cd7acfcafd4e` | 1,843 | 1,613,377 |
| sUDT and Brant xUDT, secp/OmniLock | Cancel partial ask and claim full bid receipt | `0x5f990ab325cb56d1838d8f2f75d0833c23d05eeeaedcfbd80e7d272000841129` | 1,073 | 1,675,234 |
| sUDT and Brant xUDT, secp/OmniLock | Cancel partial bid and recover accrued sUDT | `0x5e2c3bcdb4f43d870b66b36ddb75bae957feb01fce7a5e3360fb2f8ec29d06a3` | 786 | 1,672,286 |
| External and Brant xUDT, secp/secp | Two-order sweep | `0x94f6f8ba7723e93e797bb99fccb94957e504a025f0ba4c9e82959a280b31a2ab` | 1,743 | 1,753,804 |
| External and Brant xUDT, secp/secp | Cancel partial bid and recover accrued xUDT | `0x676a8b4b351bc8f32c5ff10e2e48663c8d8d21c518d39d4a10a31c7c3149614c` | 712 | 1,679,836 |

The sUDT run's disjoint fills were `0xe87a74f0a47235ed087abb9bf9fdd575492584a44403bc7d2ac7654ac049d554` and `0xf05942429fc26f5f74274a21ae4797174227b004318fde2fd28d23c89e4b5b1b`. Both required zero taker-funded maker-receipt capacity. The two runs took 39.9 and 41.5 ms from submission to observation with manual mining, and 17.7 and 34.9 ms to replay the two order histories after node and indexer readiness. These are isolated single-run samples. Retained `qualification.json` and `node.log` files are under WSL `~/.local/share/brant-phase2-evidence/brant-phase2-curve-K7VETp` and `brant-phase2-curve-EMMquJ`.

**Still open.** Secondary fee accrual, claims and authenticated attribution, maximum-size sweep benchmarks, JoyID order acceptance, durable reservation integration, and independent security review. Compatibility extensions require pinning both script identity and exact semantics for quantity conservation, owner exemptions, witness data and every permitted transition. Public deployment and P2.3 remain gated.

## First candidate settlement and recovery

- **VERIFIED on isolated CKB.** A maker published independently funded bids and asks. A single sweep settled a fractional partial ask for an xUDT withdrawn from a Brant launch and a full bid for an independently issued token. Both canonical sUDT executable bytes and canonical plain xUDT executable bytes were exercised as independently issued assets in separate runs. The sUDT run used CCC secp256k1 on the maker side and pinned OmniLock on the taker side. The taker review consumed three live funding cells.
- **VERIFIED on isolated CKB.** The partial order retained the recorded capacity and remaining inventory. Maker proceeds were paid into independently spendable receipts. Each receipt and successor binds the specific spent order outpoint and its designated output index. One maker-authorized transaction cancelled the unfilled remainder and claimed both payment receipts. A fill and a cancellation competing for one input yielded one committed transaction.
- **VERIFIED in native transaction estimation.** The funded order lock rejected a redirected payment, a one-shannon reduction in successor collateral, token inflation and cancellation without the maker authorizer. The rejected transactions were submitted only to the isolated node's cycle estimator.
- **VERIFIED on isolated CKB.** Two fills in different markets with disjoint inputs both entered the same block. After restarting CKB, a backend-independent reader replayed from the maker's original output, checked a live successor against canonical history and the indexer, recovered a closed bid, and found the single executable ask in depth discovery. It uses a validating CKB node, indexed history and the known genesis and contract identities. Archive retention, long-history pagination and reorg behavior remain open.
- **VERIFIED on isolated CKB.** The launch market rejected a one-base-unit Buy and Sell whose reserve delta was zero. The native checks identified the market lock and its zero-gross error code. The shared quote and transaction builders reject those amounts before wallet approval.
- **DERIVED from contract and builder.** A fill uses the increase in cumulative gross between two filled quantities. Asks round the cumulative amount up and bids round it down. The candidate rejects zero gross and partial transitions that would leave no gross for the remaining quantity. Token balances for the exact type hash must be equal across transaction inputs and outputs, even if the token issuer can mint. The plain profiles check script identity, 16-byte amounts and zero xUDT extension flags. The Type ID aliases require matching executable hashes in cell dependencies. The isolated runs exercised the data1 profiles.
- **DERIVED from contract and builder.** Quantities are integer base units in a u128 field. Capacities fit u64 per cell and must pay occupied capacity. Output references fit standard CKB outpoints. The native work per order scans transaction inputs and outputs, so large sweeps are bounded by their measured transaction size and cycles under node policy and block consensus limits. Indexer page size is a transport parameter. A maker chooses their authorization lock and must use a lock whose spend conditions actually authorize the proposed wallet action. P2.1's signer profiles handle the reviewed account, chain, fee and input liveness.

The output-index binding makes one maker receipt specific to one consumed order. Wallet balances or unsigned catalog entries cannot stand in for that receipt. An original publication must have a maker-lock input to enter authenticated depth. Receipt and order exit require a live input under the maker's chosen lock, so an independent exit may need wallet capacity for its fee and change. The current signer wrapper accepts a P2.1 reservation recheck callback. Durable reservation enrollment and reconciliation for the secondary order flow remain open.

## First candidate capital and fees

**VERIFIED on isolated CKB.** A 0.6-token partial ask paid 8.30769232 CKB in gross and required 106.69230768 CKB of additional maker-receipt capacity from the taker. The 0.5-token full bid paid 8.00000001 CKB in gross and required 9 CKB for the maker's token receipt beyond the returned 187 CKB bid deposit. The maker kept the sponsored receipt capacity. The ask escrow itself held 268 CKB of occupied capacity. The isolated fixture fixed network fees at 10,000 shannons per transaction. Capacity sponsorship dominates these quotes even with zero exchange fees.

**UNIMPLEMENTED.** Competitive secondary fee accrual and claims, authenticated referral registration and per-fill attribution, JoyID order acceptance, and a production release are open. A useful capital benchmark is whether independent orders can hold partial proceeds in their own successor and defer dedicated payment outputs until the maker exits. That design still needs a proof that principal, earned proceeds and fee liabilities remain independently recoverable for both sides. Repeated sweeps and maker adoption have no verified economics yet.

## First candidate receipts and measurements

Order code hash `0x86d33de5fa369a5d58215b833252c3a9fc71264dd45f8b2fce1059f74a8a6518`, executable SHA-256 `f0fa767565a6b5a8cd1d699777d6a4a1820d3de191a09a2791739411920bf747`.

| Fixture | Operation | Canonical transaction | Signed bytes | Estimated cycles |
| --- | --- | --- | ---: | ---: |
| sUDT and Brant xUDT, secp/OmniLock | Fund ask | `0x0bd2b394b8865bcad2538fda23ee96f52abbed879bbb64308aee1b6751a85110` | 1,097 | 1,667,821 |
| sUDT and Brant xUDT, secp/OmniLock | Fund bid | `0xcffd4689248e60e22779e63c4187ddcfa1abd13c083af3ee128e1d29d09cb2d9` | 734 | 1,651,052 |
| sUDT and Brant xUDT, secp/OmniLock | Two-order sweep | `0xdded9a15b9aabba308cb09c5223da9fce99ff59f29ff0ca1387fa580d5da87b7` | 2,006 | 1,617,281 |
| sUDT and Brant xUDT, secp/OmniLock | Cancel remainder and claim two receipts | `0x8e4d17229a8dddba96c90f01a21e542071798a30dda613a8aedca4f83c50250d` | 1,150 | 1,676,244 |
| External and Brant xUDT, secp/secp | Two-order sweep | `0x7c942b8a7aa63c752c55135d8165f23426a8d3d8bc65ad9ce794f71c06f51459` | 1,906 | 1,750,290 |
| External and Brant xUDT, secp/secp | Cancel remainder and claim two receipts | `0x22152ba62f111a89e834b3ea13416a931ce12d39bbcf16a409a0a1d78868aaac` | 1,076 | 1,727,832 |

The sUDT run's disjoint fills committed in the same block as `0xa84b6907eab6827a6ab4a3fd5cc841a4bfdee00acd0f63659fb7c5d8f8c3e290` and `0xd4a5ace3891392a0c38c322b64b4078bd189651569c7a01c5782b5e1a960ee98`. Submission to observation after manual mining took 35.1 ms. The xUDT run measured 34.3 ms. Recovery of the two order histories after node and indexer readiness took 38.7 ms and 26.4 ms respectively. These are single local samples on a loopback node with manually generated blocks.

The winning cancellation in the sUDT race was `0x851122dbda6cfddbcb7ab5659c2de687c567efd1222b4a8e6a8c9b7480cf503f`. Its competing fill `0x4b861b04fe63c2491a96e8247c056adc6597bb3152a7e93a5509fe987d7f6129` did not commit. Both transactions passed cycle estimation before submission against the same live order.

Raw transactions, statuses, branch-specific genesis hashes, cycle estimates and rejection traces are in `qualification.json` and `node.log` under WSL `~/.local/share/brant-phase2-evidence/brant-phase2-curve-LIONgf` and `brant-phase2-curve-EjZLFz`. The script rechecks the canonical block hash for each committed receipt. TypeScript typecheck and both fixed and legacy curve arithmetic regressions passed.

## Proposed open referrals for launch and secondary markets

**HYPOTHESIS for review before freezing public hashes.** Use a versioned on-chain registration bound to a community wallet's authorization at creation, with its payout lock hash and campaign validity in the registration. A taker's approved transaction binds the exact registry reference and fee output commitments. A read-only dependency supplies the registration to the settlement script. Its validated creation establishes control of the payout lock. Eligibility, validity and optional revocation must have native tests. All participating markets can refer to the same registration without spending a shared registry cell. A missing or expired referral routes its share to the rate card's published fallback.

Use cumulative integer fee accrual on realized gross. Let `F` be `floor(cumulativeGross * totalBps / 10_000)` and `C` be `floor(F * communityShareBps / 10_000)`. Each transition allocates `ΔC` to its authenticated referral or the configured fallback and allocates exactly `ΔF - ΔC` across the other rate-card roles. Each transition commits the recipient, fee deltas and registration reference. Price improvement and network fees stay separate from exchange fees. For secondary markets, start the economic model with a total 25–30 basis points and include occupied capacity in the all-in quote. For launch markets, bind the creator, platform and fallback payout rules at initialization, and validate a taker's optional community registration on each trade. Keep launch curve reserve, maker principal, earned proceeds, fee revenue and sponsor collateral distinct. A claim must consume its fee record or advance its authenticated claim state. Campaign time bounds need a consensus-verifiable expiry design before they can be enforced by settlement.

Avoid a spendable global accumulator. Use liabilities isolated by order or launch market, and immutable recipient-specific fee records where several transactions can claim in parallel. A claim may aggregate dust and merge into authorized wallet change. If an output requires a capacity sponsor, record its exact refundable capacity and enforce its return. Record claim provenance against canonical inputs so no two recipients or batches can claim the same shannon. Deferred fees, dust, sponsor recovery, fee conservation and abuse cases such as self-referral and related-account trading still need a native implementation and qualification. Preserve existing public hashes and separately authorize deployment of any successor.

## Reproduce

Use Linux or WSL with Node.js 24, isolated CKB 0.210.0, Clang 18, an ELF LLD linker, and the repository's existing application and native test dependencies. Build into a fresh directory.

```sh
out=$(mktemp -d)
src=labs/trade-v2-token/phase2
bash "$src/build-candidate.sh" "$out/curve"
bash "$src/build-funded-order.sh" "$out/order"
cargo build --locked --target-dir "$out/rust" \
  --manifest-path labs/trade-v2-token/gate2/smt-tools/Cargo.toml

BRANT_PHASE2_MARKET_BUILD="$out/curve" \
BRANT_PHASE22_ORDER_BINARY="$out/order/funded_order" \
BRANT_PHASE2_EVIDENCE_ROOT="$out" BRANT_PHASE2_WITH_FEES=1 \
  node --experimental-strip-types "$src/qualify-fixed-curve.mjs" \
  "$out/curve/fixed_curve_probe" "$out/rust/debug/trade-v2-smt-tools"
```

`BRANT_PHASE22_SUDT_BINARY` selects the canonical Pudge sUDT executable for the independent issuer. Obtain its bytes from output `0x0` of transaction `0xe12877ebd2c3c364dc46c5c992bcfaf4fee33fa13eebdf82c591fc9825aab769` using a read-only Pudge RPC `get_live_cell` request with data enabled. Save `cell.data.content` as bytes. The harness hashes those bytes and verifies `0xe1e354d6d643ad42724d40967e334984534e0367405c5ae42a9d7d63d77df419` before starting custody tests. `BRANT_TEST_OMNI_BINARY` selects the existing hash-checked OmniLock fixture used by P2.1. All signing and broadcasting in the harness are bound to the newly initialized loopback CKB node. The public script identities and plain xUDT layout follow the published configurations and specification. [Lumos configuration](https://raw.githubusercontent.com/ckb-js/lumos/develop/packages/config-manager/src/predefined.ts), [Nervos xUDT specification](https://github.com/nervosnetwork/rfcs/blob/master/rfcs/0052-extensible-udt/0052-extensible-udt.md)
