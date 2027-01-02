import { DatabaseSync } from "node:sqlite";
import { ccc } from "@ckb-ccc/core";
import { exchangeCatalog, type ExchangeMarket } from "./exchange-catalog.ts";
import { discoverExchangeFunding } from "./exchange-funding.ts";
import type { ExchangeBook, ExchangeManifest } from "./exchange-manifest.ts";
import { recoverExchangeLaunch } from "./exchange-operations.ts";
import { discoverFundedDepth, type FundedRpc } from "./funded-order-recovery.ts";
import { fundedTokenAmount } from "./funded-orders.ts";
import { discoverMakerVaultDepth } from "./maker-vault.ts";
import { exchangeToken } from "./exchange-sweep.ts";
import { curveSpot, type BookLevel } from "./exchange-route.ts";

const books = ["vaultFee", "standaloneFee", "vault", "standalone"] as const;
const day = 86_400_000;
type Point = { txHash: string; index: string };
type Level = BookLevel & { maker: string; capacity: bigint; tokens: bigint };
type Fill = { txHash: string; side: "buy" | "sell"; quantity: bigint; gross: bigint };

/** Read every live order and vault for a token, across all contract profiles. */
export async function readBooks(rpc: FundedRpc, manifest: ExchangeManifest, type: ccc.ScriptLike) {
  const levels: Level[] = [], fills = new Map<string, Fill>();
  const note = (root: Point, rows: readonly { txHash: string; side: "ask" | "bid"; quantity: bigint; gross: bigint }[]) => {
    for (const [at, row] of rows.entries()) fills.set(`${root.txHash}:${root.index}:${at}`,
      { ...row, side: row.side === "ask" ? "buy" : "sell" });
  };
  let complete = true;
  await Promise.all(books.flatMap(book => (["ask", "bid"] as const).map(async side => {
    const query = { genesis: manifest.genesis, codeHash: manifest.codes[book].codeHash, type, side };
    let cursor: string | undefined;
    for (let page = 0; ; page++) {
      if (page === 10) { complete = false; break; }
      if (book === "vault" || book === "vaultFee") {
        const found = await discoverMakerVaultDepth(rpc, { ...query, collectorFees: book === "vaultFee", cursor });
        for (const entry of found.entries) {
          if (!("levels" in entry) || !entry.levels) continue;
          note(entry.root, entry.fills);
          for (const level of entry.levels) levels.push({ book, side, root: entry.root, outPoint: entry.outPoint, position: level.position,
            total: level.total, remaining: level.remaining, quote: level.quote, maker: entry.maker,
            capacity: entry.collateral.capacity, tokens: entry.collateral.tokens });
        }
        cursor = found.cursor;
      } else {
        const found = await discoverFundedDepth(rpc, { ...query, compact: true, cursor });
        for (const entry of found.entries) {
          if (!("cell" in entry) || !entry.cell) continue;
          note(entry.root, entry.fills);
          levels.push({ book, side, root: entry.root, outPoint: entry.cell.outPoint as Point, position: 0, total: entry.order.total,
            remaining: entry.order.remaining, quote: entry.order.quote, maker: entry.order.maker,
            capacity: entry.cell.capacity, tokens: entry.cell.type ? fundedTokenAmount(entry.cell) : 0n });
        }
        cursor = found.cursor;
      }
      if (!cursor) break;
    }
  })));
  const price = (level: Level) => Number(level.quote) / Number(level.total);
  const side = (name: "ask" | "bid") => levels.filter(level => level.side === name)
    .sort((a, b) => name === "ask" ? price(a) - price(b) : price(b) - price(a));
  return { asks: side("ask"), bids: side("bid"), fills: [...fills.values()], complete };
}

/** A vault backs all its levels with one balance, so count no level beyond it. */
function bidCapacity(levels: readonly Level[]) {
  const makers = new Map<string, { wanted: bigint; funded: bigint }>();
  for (const level of levels) {
    const key = `${level.outPoint.txHash}:${level.outPoint.index}`;
    const row = makers.get(key) ?? { wanted: 0n, funded: level.capacity };
    row.wanted += level.quote * level.remaining / level.total;
    makers.set(key, row);
  }
  return [...makers.values()].reduce((sum, row) => sum + (row.wanted < row.funded ? row.wanted : row.funded), 0n);
}

/** Everything a market page shows, derived from canonical chain state. */
export async function readMarket(rpc: FundedRpc, manifest: ExchangeManifest, db: DatabaseSync, market: ExchangeMarket) {
  const catalog = exchangeCatalog(db, rpc, manifest);
  const [curve, book] = await Promise.all([
    market.kind === "launch" ? recoverExchangeLaunch(rpc, manifest, { initialization: market.source.txHash, collectorFees: market.collectorFees }) : undefined,
    readBooks(rpc, manifest, market.type),
  ]);
  const history = await catalog.bookHistory(market.id, book.fills);
  const executions = [
    ...(curve?.executions ?? []).map(row => ({ ...row, timestampMs: BigInt(row.timestampMs).toString(), venue: "curve" as const })),
    ...history.executions.map(({ side, timestampMs, gross, amount, txHash }) => ({ side, timestampMs, gross, amount, txHash, venue: "book" as const })),
  ].sort((a, b) => Number(a.timestampMs) - Number(b.timestampMs));
  const scale = 10n ** BigInt(market.decimals);
  const priced = (row: { gross: bigint; amount: bigint }) => row.gross * scale / row.amount;
  const since = Date.now() - day;
  const recent = executions.filter(row => Number(row.timestampMs) >= since);
  const best = (levels: readonly Level[]) => levels[0] ? levels[0].quote * scale / levels[0].total : undefined;
  const ask = best(book.asks), bid = best(book.bids), last = executions.at(-1);
  const spot = curve ? curveSpot(curve.terms, curve.inventory, scale) : undefined;
  const middle = ask !== undefined && bid !== undefined ? (ask + bid) / 2n : undefined;
  const price = spot ?? (last ? priced(last) : middle ?? ask ?? bid);
  const prior = executions.findLast(row => Number(row.timestampMs) < since) ?? recent[0];
  const reference = prior ? priced(prior) : undefined;
  return {
    market, refreshedAt: Date.now(), price, ask, bid,
    changeBps: price !== undefined && reference && recent.length ? Number((price - reference) * 10_000n / reference) : undefined,
    volume: executions.reduce((sum, row) => sum + row.gross, 0n), volume24h: recent.reduce((sum, row) => sum + row.gross, 0n),
    trades: executions.length,
    /** CKB ready to pay sellers, from the curve reserve and every funded buy order. */
    liquidity: (curve ? BigInt(curve.reserve) : 0n) + bidCapacity(book.bids),
    curve: curve && { inventory: curve.inventory, reserve: curve.reserve, terms: curve.terms,
      volume: curve.volume, holders: curve.positions.filter(row => BigInt(row.balance) > 0n).length },
    asks: book.asks, bids: book.bids, bookComplete: book.complete, executions,
  };
}
export type ExchangeMarketView = Awaited<ReturnType<typeof readMarket>>;

/** Serve the last verified view at once and refresh it behind the reader.
 * Reviews never use this view: they read the chain again when prepared. */
type Saved = { value?: ExchangeMarketView; at: number; pending?: Promise<ExchangeMarketView> };
const shared = globalThis as typeof globalThis & { brantMarketViews?: Map<string, Saved> };
export function marketView(id: string, load: () => Promise<ExchangeMarketView>, fresh = false) {
  const views = shared.brantMarketViews ??= new Map();
  const saved: Saved = views.get(id) ?? { at: 0 };
  views.set(id, saved);
  while (views.size > 256) views.delete(views.keys().next().value!);
  const age = Date.now() - saved.at;
  if (saved.value && !fresh && age < 4_000) return Promise.resolve(saved.value);
  saved.pending ??= load().then(value => { saved.value = value; saved.at = Date.now(); return value; })
    .finally(() => { saved.pending = undefined; });
  if (saved.value && !fresh && age < 600_000) { saved.pending.catch(() => {}); return Promise.resolve(saved.value); }
  return saved.pending;
}

/** A wallet's tokens, curve custody and funded orders, found from the chain by owner. */
export async function readHoldings(rpc: FundedRpc, manifest: ExchangeManifest, markets: readonly ExchangeMarket[], owner: ccc.Script,
  held: ReadonlySet<string>, view: (market: ExchangeMarket) => Promise<ExchangeMarketView>) {
  const hash = owner.hash();
  let capacity = 0n;
  const capacityRead = (async () => {
    for await (const cell of discoverExchangeFunding(rpc, { genesis: manifest.genesis, owner, blocked: held, protectedCodes: manifest.codes })) {
      capacity += cell.capacity;
    }
  })();
  const assets = Promise.all(markets.map(async market => {
    const [current, tokens, custody] = await Promise.all([view(market),
      walletTokens(rpc, manifest, owner, ccc.Script.from(market.type), held),
      market.kind === "launch" ? recoverExchangeLaunch(rpc, manifest, { initialization: market.source.txHash, collectorFees: market.collectorFees })
        .then(state => BigInt(state.positions.find(row => row.owner_lock_hash === hash)?.balance ?? 0)) : 0n]);
    const mine = new Map<string, { book: ExchangeBook; root: Point; outPoint: Point; capacity: bigint; tokens: bigint;
      levels: { side: "ask" | "bid"; total: bigint; remaining: bigint; quote: bigint }[] }>();
    for (const level of [...current.asks, ...current.bids]) {
      if (level.maker !== hash) continue;
      const key = `${level.outPoint.txHash}:${level.outPoint.index}`;
      const row = mine.get(key) ?? { book: level.book, root: level.root, outPoint: level.outPoint, capacity: level.capacity, tokens: level.tokens, levels: [] };
      row.levels.push({ side: level.side, total: level.total, remaining: level.remaining, quote: level.quote });
      mine.set(key, row);
    }
    return { market, price: current.price, tokens: tokens.amount, tokenCapacity: tokens.capacity, custody, positions: [...mine.values()] };
  }));
  const [rows] = await Promise.all([assets, capacityRead]);
  return { capacity, assets: rows };
}

/** Plain tokens a wallet already holds, so an import never needs a pasted reference. */
export async function readWalletTokens(rpc: FundedRpc, manifest: ExchangeManifest, owner: ccc.Script) {
  const found = new Map<string, { type: ccc.Script; source: Point; amount: bigint }>();
  const lock = { code_hash: owner.codeHash, hash_type: owner.hashType, args: owner.args };
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const result = await rpc("get_cells", [{ script: lock, script_type: "lock", script_search_mode: "exact",
      filter: { script_len_range: ["0x1", "0xffff"] }, with_data: true }, "asc", "0x64", ...(cursor ? [cursor] : [])]);
    for (const row of result.objects) {
      const raw = row.output.type;
      if (!raw || !/^0x[0-9a-f]{32}$/.test(row.output_data)) continue;
      const type = ccc.Script.from({ codeHash: raw.code_hash, hashType: raw.hash_type, args: raw.args });
      try { exchangeToken(manifest, type); } catch { continue; }
      const id = type.hash(), amount = ccc.numLeFromBytes(ccc.bytesFrom(row.output_data));
      const entry = found.get(id) ?? { type, source: { txHash: row.out_point.tx_hash, index: row.out_point.index }, amount: 0n };
      entry.amount += amount;
      found.set(id, entry);
    }
    if (result.objects.length < 100 || !result.last_cursor || result.last_cursor === cursor) break;
    cursor = result.last_cursor;
  }
  return [...found].map(([id, entry]) => ({ id, ...entry }));
}

async function walletTokens(rpc: FundedRpc, manifest: ExchangeManifest, owner: ccc.Script, asset: ccc.Script, held: ReadonlySet<string>) {
  let amount = 0n, capacity = 0n;
  for await (const cell of discoverExchangeFunding(rpc, { genesis: manifest.genesis, owner, asset, blocked: held, protectedCodes: manifest.codes })) {
    if (!cell.type) continue;
    amount += fundedTokenAmount(cell);
    capacity += cell.capacity;
  }
  return { amount, capacity };
}
