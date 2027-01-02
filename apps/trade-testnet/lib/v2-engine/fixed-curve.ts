const MAX_CAPACITY = (1n << 64n) - 1n;
const MAX_XUDT_AMOUNT = (1n << 128n) - 1n;
const FORMAT_VERSION = 1;
const TERMS_LENGTH = 41;

export type FixedCurveTerms = Readonly<{
  supply: bigint;
  linearReserve: bigint;
  quadraticReserve: bigint;
  capacityFloor: bigint;
}>;

function validateTerms(terms: FixedCurveTerms) {
  const { supply, linearReserve, quadraticReserve, capacityFloor } = terms;
  if (supply <= 0n || supply > MAX_XUDT_AMOUNT ||
      linearReserve < 0n || quadraticReserve < 0n ||
      linearReserve + quadraticReserve === 0n || capacityFloor <= 0n ||
      capacityFloor + linearReserve + quadraticReserve > MAX_CAPACITY) {
    throw Error("Fixed curve terms exceed the token or capacity range");
  }
}

// Terms are shannons over the entire sale. The sold fraction is exact, even
// when a raw token's marginal value is much smaller than one shannon.
function reserveUnchecked({ supply, linearReserve, quadraticReserve }: FixedCurveTerms, sold: bigint) {
  return sold * (linearReserve * supply + quadraticReserve * sold) / (supply * supply);
}

export function fixedCurveReserve(terms: FixedCurveTerms, sold: bigint) {
  validateTerms(terms);
  if (sold < 0n || sold > terms.supply) throw Error("Sold amount exceeds supply");
  return reserveUnchecked(terms, sold);
}

export function fixedCurveQuote(terms: FixedCurveTerms, inventory: bigint, side: "buy" | "sell", amount: bigint) {
  validateTerms(terms);
  if (inventory < 0n || inventory > terms.supply || amount <= 0n) {
    throw Error("Invalid inventory or trade amount");
  }
  const nextInventory = side === "buy" ? inventory - amount : inventory + amount;
  if (nextInventory < 0n || nextInventory > terms.supply) throw Error("Trade amount exceeds curve availability");
  const before = reserveUnchecked(terms, terms.supply - inventory);
  const after = reserveUnchecked(terms, terms.supply - nextInventory);
  const gross = side === "buy" ? after - before : before - after;
  if (!gross) throw Error("Trade amount rounds to zero shannons");
  return gross;
}

export function fixedCurveBuyWithinBudget(terms:FixedCurveTerms, inventory:bigint, budget:bigint) {
  validateTerms(terms);
  if(inventory<0n||inventory>terms.supply||budget<0n)throw Error("Invalid inventory or trade budget");
  const sold=terms.supply-inventory;
  const before=reserveUnchecked(terms,sold);
  let low=0n,high=inventory;
  while(low<high){
    const candidate=(low+high+1n)/2n;
    if(reserveUnchecked(terms,sold+candidate)-before<=budget)low=candidate;
    else high=candidate-1n;
  }
  const gross=reserveUnchecked(terms,sold+low)-before;
  return {quantity:gross>0n?low:0n,gross};
}

export function writeFixedMarketLE(bytes: Uint8Array, offset: number, length: number, value: bigint) {
  for (let i = 0; i < length; i++) {
    bytes[offset + i] = Number(value & 255n);
    value >>= 8n;
  }
}

export function readFixedMarketLE(bytes: Uint8Array, offset: number, length: number) {
  let value = 0n;
  for (let i = length - 1; i >= 0; i--) value = (value << 8n) | BigInt(bytes[offset + i]);
  return value;
}

export function encodeFixedCurveTerms(terms: FixedCurveTerms) {
  validateTerms(terms);
  const bytes = new Uint8Array(TERMS_LENGTH);
  bytes[0] = FORMAT_VERSION;
  writeFixedMarketLE(bytes, 1, 16, terms.supply);
  writeFixedMarketLE(bytes, 17, 8, terms.linearReserve);
  writeFixedMarketLE(bytes, 25, 8, terms.quadraticReserve);
  writeFixedMarketLE(bytes, 33, 8, terms.capacityFloor);
  return bytes;
}

export function decodeFixedCurveTerms(bytes: Uint8Array): FixedCurveTerms {
  if (bytes.length !== TERMS_LENGTH || bytes[0] !== FORMAT_VERSION) throw Error("Invalid fixed curve terms format");
  const terms = {
    supply: readFixedMarketLE(bytes, 1, 16),
    linearReserve: readFixedMarketLE(bytes, 17, 8),
    quadraticReserve: readFixedMarketLE(bytes, 25, 8),
    capacityFloor: readFixedMarketLE(bytes, 33, 8),
  };
  validateTerms(terms);
  return terms;
}
