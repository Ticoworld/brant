import { ccc } from "@ckb-ccc/core";
import { decodeFixedCurveTerms, fixedCurveReserve, readFixedMarketLE, writeFixedMarketLE } from "./fixed-curve.ts";
import { decodeFixedCustodyState } from "./fixed-custody.ts";

const SLOTS = 4;
const ZERO = "0x" + "00".repeat(32);
const BPS = 10_000n;
const MAX_CAPACITY = (1n << 64n) - 1n;
export const MAX_LAUNCH_FEE_BPS = 100n;
export const FIXED_FEE_TERMS_LENGTH = 137;
export const FIXED_FEE_STATE_LENGTH = 36;
export type FixedFeeRecipient = Readonly<{ lockHash: string; bps: bigint }>;
export type FixedFeeState = Readonly<{ carry: bigint; cursor: bigint; accrued: readonly bigint[] }>;

function rateOf(terms: readonly FixedFeeRecipient[]) {
  const owners = new Set<string>();
  let rate = 0n;
  if (terms.length !== SLOTS) throw Error("Invalid fee recipient count");
  for (const { lockHash, bps } of terms) {
    if (!/^0x[0-9a-f]{64}$/.test(lockHash) || bps < 0n ||
        (lockHash === ZERO) !== (bps === 0n) || (bps > 0n && owners.has(lockHash))) throw Error("Invalid fee recipient");
    owners.add(lockHash);
    rate += bps;
  }
  if (!rate || rate > MAX_LAUNCH_FEE_BPS) throw Error("Total market fee is outside its allowed range");
  return rate;
}

function validateState(state: FixedFeeState, rate: bigint, terms: readonly FixedFeeRecipient[]) {
  if (state.carry < 0n || state.carry >= BPS || state.cursor < 0n || state.cursor >= rate ||
      state.accrued.length !== SLOTS ||
      state.accrued.some((value, index) => value < 0n || value > MAX_CAPACITY || (!terms[index].bps && value !== 0n))) {
    throw Error("Invalid market fee state");
  }
}

export function zeroFixedFees(): FixedFeeState {
  return { carry: 0n, cursor: 0n, accrued: [0n, 0n, 0n, 0n] };
}

export function encodeFixedFeeTerms(terms: readonly FixedFeeRecipient[]) {
  rateOf(terms);
  const value = new Uint8Array(FIXED_FEE_TERMS_LENGTH);
  value[0] = 1;
  terms.forEach(({ lockHash, bps }, index) => {
    value.set(ccc.bytesFrom(lockHash), 1 + index * 34);
    writeFixedMarketLE(value, 33 + index * 34, 2, bps);
  });
  return value;
}

export function decodeFixedFeeTerms(bytes: Uint8Array) {
  if (bytes.length !== FIXED_FEE_TERMS_LENGTH || bytes[0] !== 1) throw Error("Invalid fee terms format");
  const terms = Array.from({ length: SLOTS }, (_, index) => {
    const offset = 1 + index * 34;
    return { lockHash: ccc.hexFrom(bytes.slice(offset, offset + 32)), bps: readFixedMarketLE(bytes, offset + 32, 2) };
  });
  rateOf(terms);
  return terms;
}

export function decodeFixedFeeState(terms: readonly FixedFeeRecipient[], bytes: Uint8Array): FixedFeeState {
  if (bytes.length !== FIXED_FEE_STATE_LENGTH) throw Error("Invalid fee state format");
  const state = { carry: readFixedMarketLE(bytes, 0, 2), cursor: readFixedMarketLE(bytes, 2, 2),
    accrued: Array.from({ length: SLOTS }, (_, index) => readFixedMarketLE(bytes, 4 + 8 * index, 8)) };
  validateState(state, rateOf(terms), terms);
  return state;
}

export function encodeFixedFeeState(terms: readonly FixedFeeRecipient[], state: FixedFeeState) {
  validateState(state, rateOf(terms), terms);
  const bytes = new Uint8Array(FIXED_FEE_STATE_LENGTH);
  writeFixedMarketLE(bytes, 0, 2, state.carry);
  writeFixedMarketLE(bytes, 2, 2, state.cursor);
  state.accrued.forEach((value, index) => writeFixedMarketLE(bytes, 4 + index * 8, 8, value));
  return bytes;
}

export function accruedFixedFees(state: FixedFeeState) {
  return state.accrued.reduce((sum, value) => sum + value, 0n);
}

function overlap(a: bigint, b: bigint, c: bigint, d: bigint) {
  const low = a > c ? a : c;
  const high = b < d ? b : d;
  return high > low ? high - low : 0n;
}

// Rolls sub-shannon fractions forward across trades. Each complete recipient
// cycle pays all weights exactly. Its two incomplete intervals conserve every
// shannon and keep each recipient's accrued balance monotone between claims.
export function accrueFixedFees(terms: readonly FixedFeeRecipient[], state: FixedFeeState, gross: bigint) {
  const rate = rateOf(terms);
  validateState(state, rate, terms);
  if (gross <= 0n || gross > MAX_CAPACITY) throw Error("Invalid gross consideration");
  const scaled = gross * rate + state.carry;
  const fee = scaled / BPS;
  const end = state.cursor + fee % rate;
  let start = 0n;
  const accrued = terms.map(({ bps }, index) => {
    const next = start + bps;
    const credit = (fee / rate) * bps + overlap(state.cursor, end, start, next) +
      overlap(state.cursor, end, start + rate, next + rate);
    start = next;
    return state.accrued[index] + credit;
  });
  const next = { carry: scaled % BPS, cursor: end % rate, accrued };
  validateState(next, rate, terms);
  return { fee, state: next };
}

export function claimFixedFees(terms: readonly FixedFeeRecipient[], state: FixedFeeState, owner: string, quantity: bigint) {
  validateState(state, rateOf(terms), terms);
  const index = terms.findIndex(({ lockHash, bps }) => lockHash === owner && bps > 0n);
  if (index < 0 || quantity <= 0n || quantity > state.accrued[index]) throw Error("Claim exceeds recipient's accrued market fees");
  return { ...state, accrued: state.accrued.map((value, i) => i === index ? value - quantity : value) };
}

export function decodeFixedMarketState(lockArgs: string, data: string) {
  const args = ccc.bytesFrom(lockArgs);
  const state = ccc.bytesFrom(data);
  const terms = decodeFixedCurveTerms(args.slice(0, 41));
  if (args.length !== 73 && args.length !== 73 + FIXED_FEE_TERMS_LENGTH) throw Error("Invalid fixed market args");
  const { amount: inventory, root: custodyMarker } = decodeFixedCustodyState(state.slice(0, 48));
  const reserve = fixedCurveReserve(terms, terms.supply - inventory);
  if (args.length === 73) {
    if (state.length !== 48) throw Error("Unexpected market fee state");
    return { terms, inventory, custodyMarker, reserve, fees: null, accrued: 0n };
  }
  const recipients = decodeFixedFeeTerms(args.slice(73));
  const feeState = decodeFixedFeeState(recipients, state.slice(48));
  return { terms, inventory, custodyMarker, reserve, fees: { recipients, state: feeState }, accrued: accruedFixedFees(feeState) };
}
