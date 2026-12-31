import { ccc } from "@ckb-ccc/core";

const CKB = 100_000_000n;
const NO_SUCCESSOR = 0xffffffffn;
const NULL_PARENT = "00".repeat(36);
const MAX_CAPACITY = (1n << 64n) - 1n;
const MAX_AMOUNT = (1n << 128n) - 1n;

const tokenProfiles = [
  { kind: "sudt", hashType: "type", codeHash: "0xc5e5dcf215925f7ef4dfaf5f4b4f105bc321c02776d6e7d52a1db3fcd9d011a4", explicitFlags: false },
  { kind: "sudt", hashType: "data1", codeHash: "0xe1e354d6d643ad42724d40967e334984534e0367405c5ae42a9d7d63d77df419", explicitFlags: false },
  { kind: "xudt", hashType: "data1", codeHash: "0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95", explicitFlags: true },
  { kind: "xudt", hashType: "type", codeHash: "0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb", explicitFlags: true },
] as const;

export function plainTokenProfile(script: ccc.ScriptLike) {
  const type = ccc.Script.from(script);
  const profile = tokenProfiles.find(candidate => candidate.hashType === type.hashType && candidate.codeHash === type.codeHash);
  if (!profile || !(/^0x[0-9a-f]{64}$/.test(type.args) ||
      (profile.explicitFlags && /^0x[0-9a-f]{64}00000000$/.test(type.args)))) {
    throw Error("Token script or extension flags are outside the plain asset profiles");
  }
  return profile.kind;
}

type Point = { txHash: string; index: string };
export type OrderCell = { outPoint: Point; lock: ccc.ScriptLike; type?: ccc.ScriptLike | null; capacity: bigint; data: string; opening?: string };
type Terms = { side: "ask" | "bid"; maker: string; asset: string; total: bigint; quote: bigint };
type Order = Terms & { remaining: bigint; parent: Point | null; slot: bigint };
type Output = Omit<OrderCell, "outPoint">;
type Funding = { owner: ccc.ScriptLike; wallet: readonly OrderCell[]; deps: readonly ccc.CellDepLike[]; fee: bigint };

function le(value: bigint, bytes: number) {
  if (value < 0n || value >= 1n << BigInt(bytes * 8)) throw Error("Integer exceeds its serialized field");
  let data = "";
  for (let index = 0; index < bytes; index++, value >>= 8n) data += (value & 255n).toString(16).padStart(2, "0");
  return data;
}

function read(data: string) {
  return BigInt(`0x${data.match(/../g)!.reverse().join("")}`);
}

function digest(value: string) {
  if (!/^0x[0-9a-f]{64}$/i.test(value)) throw Error("Expected a 32-byte hash");
  return value.slice(2).toLowerCase();
}

function pointBytes(point: Point) {
  return digest(point.txHash) + le(BigInt(point.index), 4);
}

function orderOpening(order: Order) {
  const { side, maker, asset, total, remaining, quote, parent, slot } = order;
  return `0x01${side === "ask" ? "00" : "01"}${digest(maker)}` +
    digest(asset) + le(total, 16) + le(remaining, 16) + le(quote, 8) + (parent ? pointBytes(parent) : NULL_PARENT) + le(slot, 4);
}

function committedLock(codeHash: string, opening: string, compact: boolean) {
  return ccc.Script.from({ codeHash, hashType: "data1", args: compact ?
    `0x02${opening.slice(4, 6)}${ccc.hashCkb(opening).slice(2)}` : opening });
}

function verifiedOpening(cell: OrderCell, codeHash: string) {
  const { args, hashType, codeHash: code } = ccc.Script.from(cell.lock);
  const compact = args.startsWith("0x02");
  const opening = compact ? cell.opening : args;
  if (hashType !== "data1" || code !== codeHash || !opening ||
      !/^0x01(?:0[01][0-9a-f]{288}|02[0-9a-f]{144})$/.test(opening) ||
      committedLock(codeHash, opening, compact).args !== args) throw Error("Unknown or unauthenticated funded order opening");
  return { compact, opening };
}

export function decodeFundedOrder(cell: OrderCell, codeHash: string): Order {
  const { opening: args } = verifiedOpening(cell, codeHash);
  if (args.startsWith("0x0102")) throw Error("Expected a funded order rather than a receipt");
  const data = args.slice(2);
  const parent = data.slice(212, 284);
  const order: Order = { side: data[3] === "0" ? "ask" : "bid", maker: `0x${data.slice(4, 68)}`,
    asset: `0x${data.slice(68, 132)}`, total: read(data.slice(132, 164)), remaining: read(data.slice(164, 196)),
    quote: read(data.slice(196, 212)), parent: parent === NULL_PARENT ? null : { txHash: `0x${parent.slice(0, 64)}`,
      index: ccc.numToHex(read(parent.slice(64))) }, slot: read(data.slice(284)) };
  if (order.slot !== BigInt(cell.outPoint.index) || !order.remaining || order.remaining > order.total || !order.quote ||
      (!order.parent && order.remaining !== order.total)) throw Error("Invalid order state or output slot");
  return order;
}

function receiptOpening(maker: string, parent: Point, slot: bigint) {
  return `0x0102${digest(maker)}${pointBytes(parent)}${le(slot, 4)}`;
}

export function openPublishedFundedCell(cell: OrderCell, codeHash: string, openings: string[]) {
  for (const witness of openings) {
    if (!witness.startsWith("0x42324f52")) continue;
    const opening = `0x${witness.slice(10)}`;
    if (committedLock(codeHash, opening, true).eq(cell.lock)) return { ...cell, opening };
  }
  throw Error("Canonical publication is missing the order opening");
}

export function openSettledFundedCell(cell: OrderCell, codeHash: string, parent: Point, witness: Uint8Array) {
  if ((witness.length !== 25 + 146 && witness.length !== 25 + 146 + 40) || witness[0] !== 0) return undefined;
  const opening = ccc.hexFrom(witness.slice(25, 171));
  const previous = decodeFundedOrder({ outPoint: parent, lock: committedLock(codeHash, opening, true),
    opening, capacity: 0n, data: "0x" }, codeHash);
  const slot = BigInt(cell.outPoint.index);
  const bytes = ccc.hexFrom(witness).slice(2);
  const payment = read(bytes.slice(34, 42));
  const successor = read(bytes.slice(42, 50));
  const quantity = read(bytes.slice(2, 34));
  if (quantity <= 0n || quantity > previous.remaining) return undefined;
  const expected = quantity === previous.remaining && slot === payment ? receiptOpening(previous.maker, parent, slot) :
    quantity < previous.remaining && slot === successor ? orderOpening({ ...previous, parent, slot, remaining: previous.remaining - quantity }) : undefined;
  if (!expected || !committedLock(codeHash, expected, true).eq(cell.lock)) return undefined;
  return { ...cell, opening: expected };
}

function tokenAmount(cell: Pick<Output, "data" | "type">) {
  if (!cell.type || !/^0x[0-9a-f]{32}$/.test(cell.data)) throw Error("Expected canonical 16-byte token data");
  return read(cell.data.slice(2));
}

function occupied(lock: ccc.ScriptLike, type?: ccc.ScriptLike | null, data = "0x") {
  return BigInt(8 + ccc.Script.from(lock).occupiedSize + (type ? ccc.Script.from(type).occupiedSize : 0) + (data.length - 2) / 2) * CKB;
}

function cumulative(order: Order, filled: bigint) {
  const numerator = order.quote * filled;
  return (numerator + (order.side === "ask" ? order.total - 1n : 0n)) / order.total;
}

export function readFundedOrder(cell: OrderCell, codeHash: string, type: ccc.ScriptLike) {
  plainTokenProfile(type);
  const order = decodeFundedOrder(cell, codeHash);
  const ask = order.side === "ask";
  const escrowed = ask ? order.remaining : order.total - order.remaining;
  if (ccc.Script.from(type).hash() !== order.asset || (escrowed
    ? !cell.type || ccc.Script.from(cell.type).hash() !== order.asset || tokenAmount(cell) !== escrowed
    : !!cell.type || cell.data !== "0x")) throw Error("Funded order asset or quantity differs from its terms");
  const before = cumulative(order, order.total - order.remaining);
  const floor = occupied(cell.lock, cell.type, cell.data);
  const deposit = cell.capacity - (ask ? before : order.quote - before);
  if (deposit < 0n || cell.capacity < floor || cell.capacity > MAX_CAPACITY) throw Error("Order collateral is insufficient");
  return { order, before, deposit, floor };
}

export function quoteFundedOrder(cell: OrderCell, codeHash: string, type: ccc.ScriptLike, quantity: bigint) {
  const { order, before, deposit, floor } = readFundedOrder(cell, codeHash, type);
  const ask = order.side === "ask";
  if (quantity <= 0n || quantity > order.remaining) throw Error("Order quantity exceeds executable depth");
  const after = cumulative(order, order.total - order.remaining + quantity);
  const gross = after - before;
  const terminal = quantity === order.remaining;
  if (!gross || (!terminal && after === order.quote)) throw Error("Fill rounds to zero or would leave a zero-gross remainder");
  const paymentType = ask ? undefined : type;
  const paymentData = ask ? "0x" : `0x${le(order.total, 16)}`;
  const retainsProceeds = !terminal;
  const { compact } = verifiedOpening(cell, codeHash);
  const paymentFloor = retainsProceeds ? 0n : occupied(committedLock(codeHash, receiptOpening(order.maker, cell.outPoint, 0n), compact), paymentType, paymentData);
  const makerDue = retainsProceeds ? 0n : ask ? cell.capacity + gross : terminal ? deposit : 0n;
  const paymentCapacity = makerDue > paymentFloor ? makerDue : paymentFloor;
  if (paymentCapacity > MAX_CAPACITY) throw Error("Maker payment exceeds a capacity field");
  const successorCapacity = terminal ? 0n : cell.capacity + (ask ? gross : -gross);
  const successorFloor = ask ? floor : occupied(cell.lock, type, paymentData);
  if (!terminal && (successorCapacity < successorFloor || successorCapacity > MAX_CAPACITY)) {
    throw Error("The unfilled order does not fit in its successor cell");
  }
  return { order, quantity, gross, grossBefore: before, grossAfter: after, terminal, deposit, paymentType, paymentData, paymentCapacity,
    sponsoredCapacity: paymentCapacity - makerDue, retainedCapacity: retainsProceeds && ask ? gross : 0n,
    retainedTokens: retainsProceeds && !ask ? quantity : 0n, successorCapacity };
}

function assemble(input: Funding, fixed: readonly OrderCell[], outputs: Output[], witnesses: string[], extraWitnesses: string[] = []) {
  const owner = ccc.Script.from(input.owner);
  const cells = [...fixed, ...input.wallet];
  if (!input.wallet.length || input.fee < 0n || input.wallet.some(cell => !owner.eq(cell.lock)) ||
      cells.some(cell => cell.capacity < occupied(cell.lock, cell.type, cell.data) || cell.capacity > MAX_CAPACITY) ||
      new Set(cells.map(cell => pointBytes(cell.outPoint))).size !== cells.length) throw Error("Invalid or duplicate reviewed inputs");
  const change = cells.reduce((sum, cell) => sum + cell.capacity, 0n) - input.fee - outputs.reduce((sum, output) => sum + output.capacity, 0n);
  if (change < 0n) throw Error("Insufficient funding for settlement and network fee");
  // CKB capacities are u64 per cell. Split aggregate wallet change only when that field requires it.
  let remaining = change;
  const floor = occupied(owner);
  while (remaining > MAX_CAPACITY) {
    const capacity = remaining - MAX_CAPACITY < floor ? remaining - floor : MAX_CAPACITY;
    outputs.push({ lock: owner, data: "0x", capacity });
    remaining -= capacity;
  }
  if (remaining) outputs.push({ lock: owner, data: "0x", capacity: remaining });
  if (outputs.some(cell => cell.capacity < occupied(cell.lock, cell.type, cell.data) || cell.capacity > MAX_CAPACITY)) {
    throw Error("Output capacity does not fit its occupied bytes or capacity field");
  }
  const tx = ccc.Transaction.from({ cellDeps: [...input.deps],
    inputs: cells.map(cell => ({ previousOutput: cell.outPoint, since: "0x0" })),
    outputs: outputs.map(({ data: _data, ...output }) => output), outputsData: outputs.map(output => output.data),
    witnesses: [...witnesses, ...input.wallet.map(() => "0x"), ...extraWitnesses],
  });
  return { tx, inputs: cells, walletIndex: fixed.length, fee: input.fee, openings: outputs.map(output => output.opening) };
}

function tokenOutput(outputs: Output[], lock: ccc.ScriptLike, type: ccc.ScriptLike, amount: bigint) {
  while (amount > 0n) {
    const piece = amount > MAX_AMOUNT ? MAX_AMOUNT : amount;
    const data = `0x${le(piece, 16)}`;
    outputs.push({ lock, type, data, capacity: occupied(lock, type, data) });
    amount -= piece;
  }
}

function balanceAssets(wallet: readonly OrderCell[], movements: Map<string, { type: ccc.ScriptLike; amount: bigint }>,
                       outputs: Output[], owner: ccc.ScriptLike) {
  const balances = new Map(movements);
  for (const cell of wallet) {
    if (!cell.type) {
      if (cell.data !== "0x") throw Error("Plain funding cells must have empty data");
      continue;
    }
    plainTokenProfile(cell.type);
    const key = ccc.Script.from(cell.type).hash();
    balances.set(key, { type: cell.type, amount: (balances.get(key)?.amount ?? 0n) + tokenAmount(cell) });
  }
  for (const { type, amount } of balances.values()) {
    if (amount < 0n) throw Error("Insufficient wallet tokens for reviewed orders");
    tokenOutput(outputs, owner, type, amount);
  }
}

type NewOrder = { type: ccc.ScriptLike; side: Terms["side"]; quantity: bigint; quote: bigint; deposit?: bigint };

export function buildFundedOrders(input: Funding & { codeHash: string; orders: readonly NewOrder[]; compact?: boolean }) {
  if (!input.orders.length) throw Error("Publication needs at least one order");
  const maker = ccc.Script.from(input.owner).hash(), openings: string[] = [];
  const movements = new Map<string, { type: ccc.ScriptLike; amount: bigint }>();
  const outputs: Output[] = input.orders.map(({ type, side, quantity, quote, deposit: supplied }, slot) => {
    plainTokenProfile(type);
    if (quantity <= 0n || quote <= 0n) throw Error("Order quantity and total quote must be positive");
    const asset = ccc.Script.from(type).hash();
    const opening = orderOpening({ side, maker, asset, total: quantity, remaining: quantity, quote, parent: null, slot: BigInt(slot) });
    const lock = committedLock(input.codeHash, opening, !!input.compact);
    const ask = side === "ask", tokenData = `0x${le(quantity, 16)}`;
    const deposit = supplied ?? occupied(lock, type, tokenData);
    if (deposit < 0n || (ask && deposit + quote > MAX_CAPACITY)) throw Error("Order deposit cannot cover settlement");
    if (input.compact) openings.push(`0x42324f52${opening.slice(2)}`);
    movements.set(asset, { type, amount: (movements.get(asset)?.amount ?? 0n) - (ask ? quantity : 0n) });
    return { lock, opening: input.compact ? opening : undefined, type: ask ? type : undefined,
      data: ask ? tokenData : "0x", capacity: deposit + (ask ? 0n : quote) };
  });
  balanceAssets(input.wallet, movements, outputs, input.owner);
  return assemble(input, [], outputs, [], openings);
}

export function buildFundedOrder(input: Funding & NewOrder & { codeHash: string; compact?: boolean }) {
  return buildFundedOrders({ ...input, orders: [input] });
}

export function buildFundedSweep(input: Funding & { codeHash: string;
  fills: readonly { cell: OrderCell; type: ccc.ScriptLike; quantity: bigint }[] }) {
  if (!input.fills.length) throw Error("Sweep requires a funded order");
  const outputs: Output[] = [], witnesses: string[] = [];
  const movements = new Map<string, { type: ccc.ScriptLike; amount: bigint }>();
  const quotes = input.fills.map(({ cell, type, quantity }) => {
    const quote = quoteFundedOrder(cell, input.codeHash, type, quantity);
    const { compact, opening } = verifiedOpening(cell, input.codeHash);
    const { order, terminal, paymentCapacity, paymentType, paymentData, successorCapacity } = quote;
    const payment = paymentCapacity ? BigInt(outputs.length) : NO_SUCCESSOR;
    if (paymentCapacity) {
      const receipt = receiptOpening(order.maker, cell.outPoint, payment);
      outputs.push({ lock: committedLock(input.codeHash, receipt, compact), opening: compact ? receipt : undefined,
        type: paymentType, data: paymentData, capacity: paymentCapacity });
    }
    const successor = terminal ? NO_SUCCESSOR : BigInt(outputs.length);
    if (!terminal) {
      const remaining = order.remaining - quantity;
      const next = orderOpening({ ...order, remaining, parent: cell.outPoint, slot: successor });
      outputs.push({ lock: committedLock(input.codeHash, next, compact), opening: compact ? next : undefined,
        type, data: `0x${le(order.side === "ask" ? remaining : order.total - remaining, 16)}`, capacity: successorCapacity });
    }
    witnesses.push(ccc.WitnessArgs.from({ lock: `0x00${le(quantity, 16)}${le(payment, 4)}${le(successor, 4)}` +
      (compact ? opening.slice(2) : "") }).toHex());
    const delta = order.side === "ask" ? quantity : -quantity;
    movements.set(order.asset, { type, amount: (movements.get(order.asset)?.amount ?? 0n) + delta });
    return quote;
  });
  balanceAssets(input.wallet, movements, outputs, input.owner);
  return { ...assemble(input, input.fills.map(fill => fill.cell), outputs, witnesses), quotes };
}

export function buildFundedExit(input: Funding & { codeHash: string; recover: readonly OrderCell[] }) {
  if (!input.recover.length) throw Error("Exit requires an order or payment receipt");
  const maker = ccc.Script.from(input.owner).hash();
  const movements = new Map<string, { type: ccc.ScriptLike; amount: bigint }>();
  const witnesses: string[] = [];
  for (const cell of input.recover) {
    const { compact, opening } = verifiedOpening(cell, input.codeHash);
    if (opening.slice(6, 70) !== digest(maker)) {
      throw Error("Exit requires the order or receipt owner");
    }
    witnesses.push(ccc.WitnessArgs.from({ lock: `0x01${le(BigInt(input.recover.length), 4)}` +
      (compact ? opening.slice(2) : "") }).toHex());
    if (cell.type) {
      const type = ccc.Script.from(cell.type), asset = type.hash();
      movements.set(asset, { type, amount: (movements.get(asset)?.amount ?? 0n) + tokenAmount(cell) });
    }
  }
  const outputs: Output[] = [];
  balanceAssets(input.wallet, movements, outputs, input.owner);
  return assemble(input, input.recover, outputs, witnesses);
}

export { assemble as assembleFundedTransaction, balanceAssets as balanceFundedAssets, occupied as fundedOccupiedCapacity,
  pointBytes as fundedPointBytes, le as fundedLE, read as readFundedLE, tokenAmount as fundedTokenAmount };
export type { Funding as FundedWallet, Output as FundedOutput };
