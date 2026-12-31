import assert from "node:assert/strict";
import { accrueFixedFees, accruedFixedFees, claimFixedFees, decodeFixedFeeState, decodeFixedFeeTerms,
  encodeFixedFeeState, encodeFixedFeeTerms, zeroFixedFees } from "../lib/v2-engine/fixed-market-fees.ts";

const terms = [
  { lockHash: "0x" + "11".repeat(32), bps: 30n },
  { lockHash: "0x" + "22".repeat(32), bps: 20n },
  { lockHash: "0x" + "33".repeat(32), bps: 25n },
  { lockHash: "0x" + "00".repeat(32), bps: 0n },
];
assert.deepEqual(decodeFixedFeeTerms(encodeFixedFeeTerms(terms)), terms);
const once = accrueFixedFees(terms, zeroFixedFees(), 123_456_789n);
let many = zeroFixedFees();
let charged = 0n;
for (const gross of [1n, 17n, 153n, 2_304n, 123_454_314n]) {
  const next = accrueFixedFees(terms, many, gross);
  assert(next.fee <= gross);
  next.state.accrued.forEach((balance, index) => assert(balance >= many.accrued[index]));
  many = next.state;
  charged += next.fee;
}
assert.deepEqual(many, once.state);
assert.equal(charged, once.fee);
assert.equal(accruedFixedFees(many), once.fee);
assert.deepEqual(decodeFixedFeeState(terms, encodeFixedFeeState(terms, many)), many);
const claimed = claimFixedFees(terms, many, terms[0].lockHash, 1n);
assert.equal(accruedFixedFees(claimed), charged - 1n);
assert.equal(claimed.carry, many.carry);
assert.equal(claimed.cursor, many.cursor);
assert.deepEqual(claimed.accrued.slice(1), many.accrued.slice(1));
assert.throws(() => claimFixedFees(terms, many, terms[3].lockHash, 1n), /recipient/);
assert.throws(() => claimFixedFees(terms, many, terms[0].lockHash, many.accrued[0] + 1n), /exceeds/);
assert.throws(() => encodeFixedFeeTerms(terms.map((t, i) => i === 0 ? { ...t, bps: 100n } : t)), /range/);
assert.throws(() => encodeFixedFeeTerms(terms.map((t, i) => i === 0 ? { ...t, lockHash: terms[1].lockHash } : t)), /recipient/);
const max = (1n << 64n) - 1n;
assert.equal(accrueFixedFees(terms, zeroFixedFees(), max).fee, max * 75n / 10000n);
console.log("Fixed market fees: exact conservation, persistent dust, independent claims and bounded terms passed");
