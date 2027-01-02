import assert from "node:assert/strict";
import { decodeFixedCurveTerms, encodeFixedCurveTerms, fixedCurveBuyWithinBudget, fixedCurveQuote, fixedCurveReserve } from "../lib/v2-engine/fixed-curve.ts";

const ckb = 100_000_000n;
const token = 10n ** 18n;
const maxCapacity = (1n << 64n) - 1n;
const maxAmount = (1n << 128n) - 1n;
const terms = {
  supply: 1_000_000_000n * token,
  linearReserve: 100_000n * ckb,
  quadraticReserve: 900_000n * ckb,
  capacityFloor: 300n * ckb,
};

assert.equal(fixedCurveReserve(terms, 0n), 0n);
assert.equal(fixedCurveReserve(terms, terms.supply / 2n), 275_000n * ckb);
assert.equal(fixedCurveReserve(terms, terms.supply), 1_000_000n * ckb);
assert.equal(fixedCurveReserve(terms, 1n), 0n);
assert.throws(() => fixedCurveQuote(terms, terms.supply, "buy", 1n), /zero shannons/);
assert.throws(() => fixedCurveQuote(terms, terms.supply - 1n, "sell", 1n), /zero shannons/);
const before = terms.supply * 43n / 100n;
const first = 101_234n * token + token / 7n;
const second = 403_267n * token + token / 11n;
const cost = fixedCurveQuote(terms, before, "buy", first + second);
assert(cost > 0n);
assert.equal(cost, fixedCurveQuote(terms, before, "buy", first) + fixedCurveQuote(terms, before - first, "buy", second));
assert.equal(cost, fixedCurveQuote(terms, before - first - second, "sell", first + second));
const budget=fixedCurveBuyWithinBudget(terms,before,cost);
assert(budget.quantity>=first+second);
assert.equal(fixedCurveQuote(terms,before,"buy",budget.quantity),budget.gross);
assert(fixedCurveQuote(terms,before,"buy",budget.quantity+1n)>cost);
assert.deepEqual(fixedCurveBuyWithinBudget(terms,before,0n),{quantity:0n,gross:0n});
assert.deepEqual(fixedCurveBuyWithinBudget(terms,0n,ckb),{quantity:0n,gross:0n});

const largest = { supply: maxAmount, capacityFloor: 1n, linearReserve: maxCapacity / 2n, quadraticReserve: maxCapacity / 2n };
const nearEnd = fixedCurveReserve(largest, maxAmount - 1n);
assert.equal(nearEnd, maxCapacity - 2n);
assert.deepEqual(decodeFixedCurveTerms(encodeFixedCurveTerms(largest)), largest);
assert.deepEqual(decodeFixedCurveTerms(encodeFixedCurveTerms(terms)), terms);
assert.throws(() => encodeFixedCurveTerms({ ...largest, capacityFloor: 2n }), /range/);
assert.throws(() => encodeFixedCurveTerms({ ...largest, supply: maxAmount + 1n }), /range/);
assert.throws(() => encodeFixedCurveTerms({ ...terms, linearReserve: -1n }), /range/);
assert.throws(() => fixedCurveQuote(terms, 0n, "buy", 1n), /availability/);
assert.throws(() => fixedCurveQuote(terms, terms.supply, "sell", 1n), /availability/);
assert.throws(() => fixedCurveReserve(terms, terms.supply + 1n), /supply/);
assert.throws(() => decodeFixedCurveTerms(encodeFixedCurveTerms(terms).slice(0, -1)), /format/);
const futureVersion = encodeFixedCurveTerms(terms);
futureVersion[0]++;
assert.throws(() => decodeFixedCurveTerms(futureVersion), /format/);
console.log("Fixed curve: exact reserves, fractional trade composition, round trips, and serialization bounds passed");
