const BPS = 10_000n;
const MAX_CAPACITY = (1n << 64n) - 1n;

/** Arithmetic shared by a prospective launch or secondary fee ledger.
 * Recipient authentication and custody transitions belong to the settlement contract. */
export function settlementFeeDelta(gross: bigint, rate: bigint, communityShare: bigint,
  feeCarry: bigint, communityCarry: bigint) {
  if (gross <= 0n || gross > MAX_CAPACITY || rate < 0n || rate > BPS || communityShare < 0n || communityShare > BPS ||
      feeCarry < 0n || feeCarry >= BPS || communityCarry < 0n || communityCarry >= BPS ||
      (!rate && feeCarry) || (!communityShare && communityCarry)) throw Error("Invalid settlement fee terms or carry");
  const scaledFee = gross * rate + feeCarry;
  const fee = scaledFee / BPS;
  const scaledCommunity = fee * communityShare + communityCarry;
  const community = scaledCommunity / BPS;
  return { fee, community, platform: fee - community, feeCarry: scaledFee % BPS, communityCarry: scaledCommunity % BPS };
}
