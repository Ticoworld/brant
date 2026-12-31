import { readFixedMarketLE, writeFixedMarketLE } from "./fixed-curve.ts";

const MAX_BALANCE = (1n << 128n) - 1n;
const MAX_REVISION = (1n << 64n) - 1n;

type CustodyLeaf = {
  balance: bigint;
  revision: bigint;
  status: 0 | 1 | 2;
};

function validLeaf({ balance, revision, status }: CustodyLeaf) {
  if (balance < 0n || balance > MAX_BALANCE || revision < 0n || revision > MAX_REVISION) return false;
  switch (status) {
    case 0: return balance === 0n && revision === 0n;
    case 1: return balance > 0n;
    case 2: return balance === 0n && revision > 0n;
    default: return false;
  }
}

export function encodeFixedCustodyLeaf(leaf: CustodyLeaf) {
  if (!validLeaf(leaf)) throw Error("Invalid Phase 2 custody leaf");
  const value = new Uint8Array(32);
  writeFixedMarketLE(value, 0, 16, leaf.balance);
  writeFixedMarketLE(value, 16, 8, leaf.revision);
  value[24] = leaf.status;
  return value;
}

export function decodeFixedCustodyLeaf(value: Uint8Array): CustodyLeaf {
  if (value.length !== 32 || value.subarray(25).some(byte => byte !== 0)) {
    throw Error("Invalid Phase 2 custody leaf encoding");
  }
  const leaf = {
    balance: readFixedMarketLE(value, 0, 16),
    revision: readFixedMarketLE(value, 16, 8),
    status: value[24] as CustodyLeaf["status"],
  };
  if (!validLeaf(leaf)) throw Error("Invalid Phase 2 custody leaf");
  return leaf;
}

export function encodeFixedCustodyState(amount: bigint, root: Uint8Array) {
  if (amount < 0n || amount > MAX_BALANCE || root.length !== 32) throw Error("Invalid Phase 2 custody state");
  const state = new Uint8Array(48);
  writeFixedMarketLE(state, 0, 16, amount);
  state.set(root, 16);
  return state;
}

export function decodeFixedCustodyState(state: Uint8Array) {
  if (state.length !== 48) throw Error("Invalid Phase 2 custody state encoding");
  return { amount: readFixedMarketLE(state, 0, 16), root: state.slice(16) };
}
