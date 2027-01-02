/** Convert only at presentation boundaries; chain values remain raw integers. */
export function tokenScale(decimals = 0): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 8) throw Error('Invalid token precision');
  return 10n ** BigInt(decimals);
}
/** The price an order was placed at. Its stored total is rounded down, so the price is rounded back up. */
export const orderPrice = (quote: bigint, total: bigint, decimals: number) => (quote * tokenScale(decimals) + total - 1n) / total;
export function parseTokenAmount(value: string, decimals = 0): bigint {
  const scale = tokenScale(decimals);
  if (value.length > 40 || !/^(0|[1-9]\d*)(?:\.\d+)?$/.test(value)) throw Error('Invalid token quantity');
  const [whole, fraction = ''] = value.split('.');
  if (fraction.length > decimals || (!decimals && value.includes('.'))) throw Error('Too many decimal places');
  return BigInt(whole) * scale + BigInt(fraction.padEnd(decimals, '0') || '0');
}
export function formatTokenAmount(raw: bigint, decimals = 0): string {
  const scale = tokenScale(decimals);
  if (raw < 0n) return '-' + formatTokenAmount(-raw, decimals);
  if (!decimals) return raw.toString();
  const fraction = (raw % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return (raw / scale).toString() + (fraction ? '.' + fraction : '');
}
