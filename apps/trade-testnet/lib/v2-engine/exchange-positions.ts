import { ccc } from "@ckb-ccc/core";
import type { ExchangeBook, ExchangeManifest } from "./exchange-manifest.ts";
import { discoverCommunityRecords, type ExchangePoint } from "./exchange-collectors.ts";
import { discoverFeeCollectors } from "./fee-collector.ts";
import { decodeFixedCustodyLeaf } from "./fixed-custody.ts";
import { canonicalFundedTransaction, fundedOutputOf, indexedOnChain, recoverFundedOrder, type FundedRpc } from "./funded-order-recovery.ts";
import { decodeFundedOrder, fundedTokenAmount, readFundedLE, type OrderCell } from "./funded-orders.ts";
import { findVaultPublication, recoverMakerVault } from "./maker-vault.ts";

export type PositionLevel = { side: "ask" | "bid"; total: bigint; remaining: bigint; quote: bigint };
/** One order or vault, with everything it still holds for its owner, sold or not.
 * `type` is missing only for an unfilled buy order on a token nobody has named yet. */
export type OwnedPosition = { book: ExchangeBook; root: ExchangePoint; outPoint: ExchangePoint; asset: string; type?: ccc.Script;
  capacity: bigint; tokens: bigint; levels: PositionLevel[] };
type IndexedCell = { out_point: { tx_hash: string; index: string };
  output: { capacity: string; lock: { code_hash: string; hash_type: ccc.HashType; args: string };
    type?: { code_hash: string; hash_type: ccc.HashType; args: string } | null }; output_data: string };

const pointOf = (raw: IndexedCell["out_point"]): ExchangePoint => ({ txHash: raw.tx_hash, index: raw.index });
const scriptOf = (raw: IndexedCell["output"]["lock"]) => ccc.Script.from({ codeHash: raw.code_hash, hashType: raw.hash_type, args: raw.args });

async function everyCell(rpc: FundedRpc, codeHash: string, args: string) {
  const cells: IndexedCell[] = [];
  for (let cursor: string | undefined; ;) {
    const page = await rpc("get_cells", [{ script: { code_hash: codeHash, hash_type: "data1", args }, script_type: "lock",
      script_search_mode: "prefix", with_data: true }, "asc", "0x64", cursor ?? null]);
    if (!Array.isArray(page?.objects)) throw Error("The CKB index returned an invalid page");
    cells.push(...page.objects);
    if (page.objects.length < 100) return cells;
    if (!page.last_cursor || page.last_cursor === cursor) throw Error("The CKB index cursor did not advance");
    cursor = page.last_cursor;
  }
}

async function currentIndex(rpc: FundedRpc, genesis: string) {
  const [actual, tip, index] = await Promise.all([rpc("get_block_hash", ["0x0"]), rpc("get_tip_header"), rpc("get_indexer_tip")]);
  if (actual !== genesis || !await indexedOnChain(rpc, tip, index)) throw Error("Wrong CKB network, or its index is catching up");
}

/** Anyone can create a cell that only looks like an order, so a malformed one is skipped.
 * A node that fails to answer is different: it could hide a real balance, so it fails the whole read. */
async function readable<T>(rpc: FundedRpc, work: (rpc: FundedRpc) => Promise<T>) {
  let failure: { error: unknown } | undefined;
  const watched: FundedRpc = (method, params) => rpc(method, params).catch(error => { failure = { error }; throw error; });
  const result = await work(watched).catch(() => undefined);
  if (failure) throw failure.error;
  return result;
}

/** Walk an order or a sale payment back to the publication its owner signed. */
async function orderRoot(rpc: FundedRpc, cell: OrderCell, codeHash: string) {
  for (let at = cell; ;) {
    const opening = at.opening ?? ccc.Script.from(at.lock).args;
    const parent = opening.startsWith("0x0102") ? { txHash: `0x${opening.slice(70, 134)}`,
      index: ccc.numToHex(readFundedLE(opening.slice(134, 142))) } : decodeFundedOrder(at, codeHash).parent;
    if (!parent) return at;
    at = fundedOutputOf(await canonicalFundedTransaction(rpc, parent.txHash), Number(BigInt(parent.index)), true);
  }
}

/** Find every order, vault and uncollected sale payment that belongs to one wallet, from the chain alone. */
export async function discoverPositions(rpc: FundedRpc, manifest: ExchangeManifest, owner: string, known: readonly ccc.ScriptLike[] = []) {
  const { genesis, codes } = manifest;
  await currentIndex(rpc, genesis);
  const types = new Map(known.map(type => [ccc.Script.from(type).hash(), ccc.Script.from(type)]));
  const singles = (["standaloneFee", "standalone"] as const).map(async book => {
    const { codeHash } = codes[book], roots = new Map<string, OrderCell>();
    // Compact orders commit to their maker, so each one is opened. Older orders name the maker outright.
    const found = (await Promise.all(["0x02", ...["00", "01", "02"].map(kind => `0x01${kind}${owner.slice(2)}`)]
      .map(args => everyCell(rpc, codeHash, args)))).flat();
    for (const { output } of found) if (output.type) { const type = scriptOf(output.type); types.set(type.hash(), type); }
    await Promise.all(found.map(raw => readable(rpc, async watched => {
      const point = pointOf(raw.out_point);
      const cell = fundedOutputOf(await canonicalFundedTransaction(watched, point.txHash), Number(BigInt(point.index)), true);
      const opening = cell.opening ?? ccc.Script.from(cell.lock).args;
      if (opening.slice(6, 70) !== owner.slice(2)) return;
      const root = await orderRoot(watched, cell, codeHash);
      roots.set(`${root.outPoint.txHash}:${BigInt(root.outPoint.index)}`, root);
    })));
    return { book, codeHash, roots: [...roots.values()] };
  });
  const vaults = (["vaultFee", "vault"] as const).map(async book => {
    const { codeHash } = codes[book];
    const rows = await Promise.all((await everyCell(rpc, codeHash, "0x03")).map(raw => readable(rpc, async watched => {
      if (!raw.output.type) return;
      const type = scriptOf(raw.output.type), publication = await findVaultPublication(watched, pointOf(raw.out_point), codeHash);
      if (publication.maker !== owner) return;
      const live = await recoverMakerVault(watched, { genesis, codeHash, type, root: publication.root, collectorFees: book === "vaultFee" });
      if (live.state !== "live" || live.book.maker !== owner) return;
      types.set(type.hash(), type);
      return { book, root: publication.root, outPoint: live.cell.outPoint, asset: type.hash(), type, capacity: live.cell.capacity,
        tokens: fundedTokenAmount(live.cell), levels: live.book.levels.map(({ side, total, remaining, quote }) => ({ side, total, remaining, quote })) };
    })));
    return rows.filter(row => row !== undefined) as OwnedPosition[];
  });
  const [vaultRows, single] = await Promise.all([Promise.all(vaults), Promise.all(singles)]);
  const orders = await Promise.all(single.flatMap(({ book, codeHash, roots }) => roots.map(root => readable(rpc, async watched => {
    const order = decodeFundedOrder(root, codeHash), type = root.type ? ccc.Script.from(root.type) : types.get(order.asset as ccc.Hex);
    const base = { book, root: root.outPoint, asset: order.asset, type };
    const level = { side: order.side, total: order.total, quote: order.quote };
    // Without a token script the history cannot be replayed, but the order itself is still readable.
    if (!type) return { ...base, outPoint: root.outPoint, capacity: root.capacity, tokens: 0n, levels: [{ ...level, remaining: order.remaining }] };
    const state = await recoverFundedOrder(watched, { genesis, codeHash, root: root.outPoint, type });
    const cells = state.state === "live" ? [state.latest] : [];
    for (const { payment } of state.fills) {
      if (payment && (await watched("get_live_cell", [{ tx_hash: payment.outPoint.txHash, index: payment.outPoint.index }, false]))?.status === "live") cells.push(payment);
    }
    if (!cells.length) return;
    const sold = state.fills.reduce((sum, fill) => sum + fill.quantity, 0n);
    return { ...base, outPoint: cells[0].outPoint, capacity: cells.reduce((sum, cell) => sum + cell.capacity, 0n),
      tokens: cells.reduce((sum, cell) => cell.type ? sum + fundedTokenAmount(cell) : sum, 0n),
      levels: [{ ...level, remaining: state.state === "live" ? order.total - sold : 0n }] };
  }))));
  return [...vaultRows.flat(), ...orders.filter(row => row !== undefined)] as OwnedPosition[];
}

/** Every custody change carries its owner's new balance, so the newest one answers for that owner.
 * A withdrawal replays the full history again before anything is signed. */
async function latestCustody(rpc: FundedRpc, initialization: string, owner: string) {
  const launch = await canonicalFundedTransaction(rpc, initialization), lock = launch.outputs[2]?.lock;
  if (!lock) throw Error("The launch has no custody output");
  const seen = new Set<string>();
  for (let cursor: string | undefined; ;) {
    const page = await rpc("get_transactions", [{ script: lock, script_type: "lock", script_search_mode: "exact" }, "desc", "0x64", cursor ?? null]);
    if (!Array.isArray(page?.objects)) throw Error("The CKB index returned an invalid page");
    const hashes = [...new Set<string>(page.objects.map((row: { tx_hash: string }) => row.tx_hash))].filter(hash => !seen.has(hash));
    const changes = await Promise.all(hashes.map(async hash => {
      seen.add(hash);
      const tx = (await rpc("get_transaction", [hash]))?.transaction as { inputs: unknown[]; witnesses: string[] } | undefined;
      const witness = tx?.witnesses[tx.inputs.length];
      if (!witness?.startsWith("0x4232534d") || `0x${witness.slice(26, 90)}` !== owner) return;
      return decodeFixedCustodyLeaf(ccc.bytesFrom(`0x${witness.slice(154, 218)}`)).balance;
    }));
    const latest = changes.find(balance => balance !== undefined);
    if (latest !== undefined) return latest;
    if (page.objects.length < 100) return 0n;
    if (!page.last_cursor || page.last_cursor === cursor) throw Error("The CKB index cursor did not advance");
    cursor = page.last_cursor;
  }
}

export type CustodyBalance = { asset: string; type: ccc.Script; initialization: string; collectorFees: boolean; balance: bigint };
/** Tokens held for one wallet inside launch markets, found from the contracts themselves. */
export async function discoverCustody(rpc: FundedRpc, manifest: ExchangeManifest, owner: string): Promise<CustodyBalance[]> {
  await currentIndex(rpc, manifest.genesis);
  const rows = await Promise.all([true, false].map(async collectorFees => {
    const code = collectorFees ? manifest.codes.collectorMarket : manifest.codes.launchMarket;
    const cells = (await everyCell(rpc, code.codeHash, "0x")).filter(({ output }) => output.type);
    const tokens = new Map(cells.filter(({ output }) => output.type!.hash_type === "data1").map(raw => [raw.output.type!.args, raw]));
    return Promise.all([...tokens.values()].map(raw => readable(rpc, async watched => {
      const type = scriptOf(raw.output.type!);
      // The issuer mints once, in the launch itself, so the token's first transaction is its launch.
      const history = await watched("get_transactions", [{ script: raw.output.type, script_type: "type", script_search_mode: "exact" }, "asc", "0x1"]);
      const initialization = history?.objects?.[0]?.tx_hash;
      if (!initialization) return;
      const balance = await latestCustody(watched, initialization, owner);
      return balance > 0n ? { asset: type.hash(), type, initialization, collectorFees, balance } : undefined;
    })));
  }));
  return rows.flat().filter(row => row !== undefined) as CustodyBalance[];
}

/** Community rewards this wallet can collect, and the deposit that comes back with them. */
export async function discoverRewards(rpc: FundedRpc, manifest: ExchangeManifest, owner: ccc.Script) {
  // This wallet keeps the collectors every trade needs, so it has nothing to close.
  if (owner.hash() === manifest.feePolicy.platform) return { fees: 0n, deposit: 0n };
  let fees = 0n, deposit = 0n, cursor: string | undefined;
  do {
    const page = await discoverFeeCollectors(rpc, { genesis: manifest.genesis, codeHash: manifest.codes.collector.codeHash, beneficiary: owner.hash(), cursor });
    for (const { cell, capacityAboveFloor } of page.cells) { fees += capacityAboveFloor; deposit += cell.capacity - capacityAboveFloor; }
    if (cursor && cursor === page.cursor) throw Error("The CKB index cursor did not advance");
    cursor = page.cursor;
  } while (cursor);
  for (const cell of await discoverCommunityRecords(rpc, manifest.codes.community.codeHash, owner)) deposit += cell.capacity;
  return { fees, deposit };
}
