import { ccc } from "@ckb-ccc/core";
import { decodeFundedOrder, openPublishedFundedCell, openSettledFundedCell, plainTokenProfile, quoteFundedOrder,
  readFundedOrder, type OrderCell } from "./funded-orders.ts";

type Rpc = (method: string, params?: unknown[]) => Promise<any>;
type Point = OrderCell["outPoint"];
type RpcPoint = { tx_hash: string; index: string };
type RpcScript = { code_hash: string; hash_type: ccc.ScriptLike["hashType"]; args: string };
type RpcTransaction = { hash: string; inputs: { previous_output: RpcPoint }[];
  outputs: { capacity: string; lock: RpcScript; type?: RpcScript | null }[];
  outputs_data: string[]; witnesses: string[] };

const rpcPoint = (point: Point) => ({ tx_hash: point.txHash, index: ccc.numToHex(BigInt(point.index)) });
const samePoint = (point: Point, raw: RpcPoint) => point.txHash === raw.tx_hash && BigInt(point.index) === BigInt(raw.index);
const scriptOf = (raw: RpcScript) => ccc.Script.from({ codeHash: raw.code_hash, hashType: raw.hash_type, args: raw.args });
const uintLE = (bytes: Uint8Array) => bytes.reduceRight((sum, byte) => (sum << 8n) | BigInt(byte), 0n);
const settlementWitness = (witness: string) => ccc.bytesFrom(ccc.WitnessArgs.fromBytes(ccc.bytesFrom(witness)).lock ?? "0x");

function outputOf(tx: RpcTransaction, index: number, open = false): OrderCell {
  const output = tx.outputs[index];
  if (!output || tx.outputs_data[index] === undefined) throw Error("Missing transaction output");
  const cell = { outPoint: { txHash: tx.hash, index: ccc.numToHex(index) }, lock: scriptOf(output.lock),
    type: output.type ? scriptOf(output.type) : undefined, data: tx.outputs_data[index], capacity: BigInt(output.capacity) };
  if (!open || !cell.lock.args.startsWith("0x02")) return cell;
  for (const [input, { previous_output }] of tx.inputs.entries()) {
    const raw = tx.witnesses[input];
    const size = raw ? ccc.bytesFrom(raw).length : 0;
    if (size !== 45 + 146 && size !== 45 + 146 + 40) continue;
    try {
      const result = openSettledFundedCell(cell, cell.lock.codeHash,
        { txHash: previous_output.tx_hash, index: previous_output.index }, settlementWitness(raw));
      if (result) return result;
    } catch {
      // Other input groups may carry unrelated witnesses of this size.
    }
  }
  return openPublishedFundedCell(cell, cell.lock.codeHash, tx.witnesses.slice(tx.inputs.length));
}

async function canonicalTransaction(rpc: Rpc, hash: string): Promise<RpcTransaction> {
  const receipt = await rpc("get_transaction", [hash, "0x1"]);
  const status = receipt?.tx_status;
  if (status?.status !== "committed" || !status.block_hash || !status.block_number ||
      await rpc("get_block_hash", [status.block_number]) !== status.block_hash) throw Error("Order history is not canonically committed");
  const block = await rpc("get_block", [status.block_hash]);
  const transaction = block?.transactions?.find((tx: RpcTransaction) => tx.hash === hash);
  if (!transaction) throw Error("Order transaction is absent from its canonical block");
  return transaction;
}

async function findSpender(rpc: Rpc, cell: OrderCell) {
  const lock = ccc.Script.from(cell.lock);
  const query = { script: { code_hash: lock.codeHash, hash_type: lock.hashType, args: lock.args },
    script_type: "lock", script_search_mode: "exact" };
  let cursor: string | undefined;
  const inspected = new Set<string>();
  for (;;) {
    const page = await rpc("get_transactions", [query, "asc", "0x64", cursor ?? null]);
    if (!page?.objects?.length) break;
    for (const hit of page.objects) {
      if (hit.io_type !== "input" || inspected.has(hit.tx_hash)) continue;
      inspected.add(hit.tx_hash);
      const tx = await canonicalTransaction(rpc, hit.tx_hash);
      const input = tx.inputs.findIndex(entry => samePoint(cell.outPoint, entry.previous_output));
      if (input >= 0) return { tx, input };
    }
    if (!page.last_cursor || page.last_cursor === cursor) throw Error("Order history cursor did not advance");
    cursor = page.last_cursor;
  }
  throw Error("Canonical spender is unavailable from this node's indexer");
}

/** New blocks may extend the chain while history is being read. A snapshot
 * remains sound only while the block it started from is still canonical. */
export async function snapshotExtended(rpc: Rpc, start: { number: string; hash: string }) {
  const tip = await rpc("get_tip_header");
  if (tip?.hash === start.hash) return false;
  if (await rpc("get_block_hash", [start.number]) !== start.hash) throw Error("The chain reorganized. Refresh and try again.");
  return true;
}

/** An index page may trail the tip by a block, but must belong to this chain. */
export async function indexedOnChain(rpc: Rpc, tip: { hash?: string } | null, index: { block_hash?: string; block_number?: string } | null) {
  return !!tip?.hash && !!index?.block_hash && (index.block_hash === tip.hash ||
    await rpc("get_block_hash", [index.block_number]) === index.block_hash);
}

/** Recover from a maker publication outpoint using a validating CKB node with history and an indexer. */
export async function recoverFundedOrder(rpc: Rpc, request: { genesis: string; codeHash: string; root: Point; type: ccc.ScriptLike }) {
  const [genesis, start, indexed] = await Promise.all([
    rpc("get_block_hash", ["0x0"]), rpc("get_tip_header"), rpc("get_indexer_tip"),
  ]);
  if (genesis !== request.genesis) throw Error("Wrong order network");
  if (!await indexedOnChain(rpc, start, indexed)) throw Error("Order indexer is behind the chain tip");
  const publication = await canonicalTransaction(rpc, request.root.txHash);
  let cell = outputOf(publication, Number(BigInt(request.root.index)), true);
  const root = decodeFundedOrder(cell, request.codeHash);
  if (root.parent) throw Error("Recovery requires the original publication outpoint");
  let publishedByMaker = false;
  for (const { previous_output } of publication.inputs) {
    if (/^0x0{64}$/.test(previous_output.tx_hash)) continue;
    const origin = await canonicalTransaction(rpc, previous_output.tx_hash);
    if (ccc.Script.from(outputOf(origin, Number(BigInt(previous_output.index))).lock).hash() === root.maker) {
      publishedByMaker = true;
      break;
    }
  }
  if (!publishedByMaker) throw Error("The publication did not spend a maker-authorized input");
  const fills: { txHash: string; payment?: OrderCell; quantity: bigint; gross: bigint; retainedCapacity: bigint; retainedTokens: bigint }[] = [];
  let state: "live" | "filled" | "cancelled";
  for (;;) {
    const { order } = readFundedOrder(cell, request.codeHash, request.type);
    const live = await rpc("get_live_cell", [rpcPoint(cell.outPoint), true]);
    if (live.status === "live") {
      const raw = live.cell.output;
      if (!ccc.Script.from(cell.lock).eq(scriptOf(raw.lock)) || BigInt(raw.capacity) !== cell.capacity ||
          live.cell.data.content !== cell.data || (raw.type ? scriptOf(raw.type).hash() : undefined) !==
          (cell.type ? ccc.Script.from(cell.type).hash() : undefined)) throw Error("Live order differs from committed history");
      state = "live";
      break;
    }
    const { tx, input } = await findSpender(rpc, cell);
    const witness = settlementWitness(tx.witnesses[input]);
    const openingSize = cell.opening ? 146 : 0;
    if (witness.length === 5 + openingSize && witness[0] === 1) {
      state = "cancelled";
      break;
    }
    if ((witness.length !== 25 + openingSize && witness.length !== 65 + openingSize) || witness[0] !== 0) {
      throw Error("Unknown committed order transition");
    }
    const quantity = uintLE(witness.slice(1, 17));
    const quote = quoteFundedOrder(cell, request.codeHash, request.type, quantity);
    const paymentIndex = uintLE(witness.slice(17, 21));
    const payment = paymentIndex === 0xffffffffn ? undefined : outputOf(tx, Number(paymentIndex), true);
    fills.push({ txHash: tx.hash, payment, quantity, gross: quote.gross, retainedCapacity: quote.retainedCapacity,
      retainedTokens: quote.retainedTokens });
    if (quote.terminal) {
      state = "filled";
      break;
    }
    const next = outputOf(tx, Number(uintLE(witness.slice(21, 25))), true);
    const successor = decodeFundedOrder(next, request.codeHash);
    if (!successor.parent || !samePoint(successor.parent, rpcPoint(cell.outPoint)) ||
        successor.remaining !== order.remaining - quantity || next.capacity !== quote.successorCapacity) {
      throw Error("Order successor differs from its committed parent transition");
    }
    cell = next;
  }
  if (await snapshotExtended(rpc, start) && state === "live" &&
      (await rpc("get_live_cell", [rpcPoint(cell.outPoint), false]))?.status !== "live") throw Error("The order changed while it was being read. Refresh and try again.");
  return { state, order: root, latest: cell, fills, tip: start.hash };
}

/** Page live candidates by contract and side, and verify provenance before reporting executable quotes. */
export async function discoverFundedDepth(rpc: Rpc, request: { genesis: string; codeHash: string;
  type: ccc.ScriptLike; side: "ask" | "bid"; quantity?: bigint; cursor?: string; compact?: boolean }) {
  plainTokenProfile(request.type);
  const [genesis, start, index] = await Promise.all([
    rpc("get_block_hash", ["0x0"]), rpc("get_tip_header"), rpc("get_indexer_tip"),
  ]);
  if (genesis !== request.genesis || !await indexedOnChain(rpc, start, index)) throw Error("Wrong network or stale order indexer");
  const book = { script: { code_hash: request.codeHash, hash_type: "data1",
    args: `0x${request.compact ? "02" : "01"}${request.side === "ask" ? "00" : "01"}` },
    script_type: "lock", script_search_mode: "prefix" };
  const page = await rpc("get_cells", [book, "asc", "0x64", request.cursor ?? null]);
  if (!Array.isArray(page?.objects)) throw Error("Order indexer returned an invalid page");
  const asset = ccc.Script.from(request.type).hash();
  const entries = (await Promise.all(page.objects.map(async (indexed: any) => {
    let point: Point = { txHash: indexed.out_point.tx_hash, index: indexed.out_point.index };
    let quote;
    try {
      const { output, output_data } = indexed;
      const cell: OrderCell = request.compact ? outputOf(await canonicalTransaction(rpc, point.txHash), Number(BigInt(point.index)), true) :
        { outPoint: point, capacity: BigInt(output.capacity), lock: scriptOf(output.lock),
          type: output.type ? scriptOf(output.type) : undefined, data: output_data };
      const order = decodeFundedOrder(cell, request.codeHash);
      if (order.asset !== asset) return;
      const quantity = request.quantity === undefined || request.quantity > order.remaining ? order.remaining : request.quantity;
      quote = quoteFundedOrder(cell, request.codeHash, request.type, quantity);
      const first = cell.outPoint;
      let current = order;
      while (current.parent) {
        const producer = await canonicalTransaction(rpc, point.txHash);
        const parent = current.parent;
        const input = producer.inputs.findIndex(input => samePoint(parent, input.previous_output));
        if (input < 0) throw Error("Order parent was not spent by its reported successor");
        const witness = settlementWitness(producer.witnesses[input]);
        const size = request.compact ? 171 : 25;
        if ((witness.length !== size && witness.length !== size + 40) || witness[0] || uintLE(witness.slice(21, 25)) !== BigInt(point.index)) {
          throw Error("Output is not the committed successor");
        }
        point = parent;
        current = decodeFundedOrder(outputOf(await canonicalTransaction(rpc, point.txHash), Number(BigInt(point.index)), true), request.codeHash);
      }
      const recovered = await recoverFundedOrder(rpc, { ...request, root: point });
      if (recovered.state !== "live" || !samePoint(first, rpcPoint(recovered.latest.outPoint))) return;
      return { ...quote, cell: recovered.latest, root: point, fills: recovered.fills.map(({ txHash, quantity, gross }) =>
        ({ txHash, side: request.side, quantity, gross })) };
    } catch (error) {
      // Index results are public and can contain malformed or unauthenticated orders.
      // Keep their failure visible to callers alongside valid entries on the same page.
      return { rejected: indexed.out_point as RpcPoint, reason: error instanceof Error ? error.message : String(error) };
    }
  }))).filter(entry => entry !== undefined);
  await snapshotExtended(rpc, start);
  return { entries, cursor: page.objects.length ? page.last_cursor as string : undefined, tip: start.hash as string };
}

export { canonicalTransaction as canonicalFundedTransaction, findSpender as findFundedSpender,
  outputOf as fundedOutputOf, rpcPoint as fundedRpcPoint };
export type { Rpc as FundedRpc };
