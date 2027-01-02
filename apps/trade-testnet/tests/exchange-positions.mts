// A wallet must see everything its orders still hold, including orders that have filled completely.
// Runs the real order and vault builders against an in-memory chain, then reads it back by owner.
import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/core";
import { cccA } from "@ckb-ccc/core/advanced";
import { chainActivity } from "../lib/v2-engine/exchange-activity.ts";
import type { ExchangeManifest } from "../lib/v2-engine/exchange-manifest.ts";
import { prepareExchangeOperation, type ExchangeOperation } from "../lib/v2-engine/exchange-operations.ts";
import { discoverPositions } from "../lib/v2-engine/exchange-positions.ts";
import { buildFundedSweep, type OrderCell } from "../lib/v2-engine/funded-orders.ts";
import { buildVaultSweep, recoverMakerVault } from "../lib/v2-engine/maker-vault.ts";

const unit = 100_000_000n, h = (n: number) => "0x" + n.toString(16).padStart(64, "0");
const codes = ["launchMarket", "launchCustody", "launchInitializer", "collectorMarket", "collectorCustody", "collectorInitializer",
  "standalone", "standaloneFee", "vault", "vaultFee", "collector", "community"];
const pin = (n: number) => ({ codeHash: h(n), hashType: "data1", dataHash: h(n), outPoint: { txHash: h(n), index: "0x0" } });
const xudt = "0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95";
const wallet = (n: number) => ccc.Script.from({ codeHash: "0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8", hashType: "type", args: "0x" + String(n).padStart(40, "0") });
const maker = wallet(1), taker = wallet(2);
const manifest = { version: 1, chain: "ckb_testnet", genesis: h(900), codes: Object.fromEntries(codes.map((name, at) => [name, pin(at + 1)])),
  tokens: [{ ...pin(50), codeHash: xudt }], wallets: { secp: pin(51), omni: pin(52), joy: [pin(53)] },
  feePolicy: { platform: h(99), rateBps: 30, communityBps: 2000 } } as unknown as ExchangeManifest;
const token = ccc.Script.from({ codeHash: xudt, hashType: "data1", args: h(77) }), unseen = ccc.Script.from({ codeHash: xudt, hashType: "data1", args: h(78) });
const le = (n: bigint) => ccc.hexFrom(ccc.numLeToBytes(n, 16));

type Raw = ReturnType<typeof cccA.JsonRpcTransformers.transactionFrom> & { hash: string };
const blocks: Raw[] = [], txs = new Map<string, { tx: Raw; at: number }>(), spent = new Set<string>();
const key = (hash: string, index: unknown) => `${hash}:${BigInt(index as string)}`, blockHash = (at: number) => h(10_000 + at);
function commit(tx: ccc.Transaction) {
  const raw = { ...cccA.JsonRpcTransformers.transactionFrom(tx), hash: tx.hash() } as Raw;
  for (const input of raw.inputs) spent.add(key(input.previous_output.tx_hash, input.previous_output.index));
  txs.set(raw.hash, { tx: raw, at: blocks.push(raw) - 1 });
  return raw.hash;
}
let broken = "";
const rpc = async (method: string, params: any[] = []): Promise<any> => {
  if (method === broken) throw Error("node failure");
  const tip = { number: ccc.numToHex(blocks.length), hash: blockHash(blocks.length) };
  const matches = (script: any, query: any, mode: string) => script && script.code_hash === query.code_hash && script.hash_type === query.hash_type &&
    (mode === "exact" ? script.args === query.args : script.args.startsWith(query.args));
  switch (method) {
    case "get_block_hash": return BigInt(params[0]) ? blockHash(Number(BigInt(params[0]))) : h(900);
    case "get_tip_header": return tip;
    case "get_indexer_tip": return { block_number: tip.number, block_hash: tip.hash };
    case "get_raw_tx_pool": return { pending: [], proposed: [] };
    case "tx_pool_info": return { min_fee_rate: "0x3e8", tx_size_limit: "0x7d000" };
    case "get_consensus": return { max_block_bytes: "0x91c08" };
    case "get_header": return { timestamp: "0x1" };
    case "get_block": return { transactions: [blocks[Number(BigInt(params[0])) - 10_000 - 1]] };
    case "get_transaction": { const found = txs.get(params[0]); return found && { transaction: found.tx,
      tx_status: { status: "committed", block_hash: blockHash(found.at + 1), block_number: ccc.numToHex(found.at + 1), tx_index: "0x0" } }; }
    case "get_live_cell": { const point = params[0], output = txs.get(point.tx_hash)?.tx.outputs[Number(BigInt(point.index))];
      return output && !spent.has(key(point.tx_hash, point.index)) ? { status: "live", block_hash: tip.hash, cell: { output,
        data: { content: txs.get(point.tx_hash)!.tx.outputs_data[Number(BigInt(point.index))] } } } : { status: "unknown" }; }
    case "get_cells": {
      const [query, , , cursor] = params;
      if (cursor) return { objects: [], last_cursor: cursor };
      return { last_cursor: "0x1", objects: blocks.flatMap(tx => tx.outputs.flatMap((output: any, index) => {
        const other = query.filter?.script, mode = query.script_search_mode ?? "prefix";
        if (spent.has(key(tx.hash, ccc.numToHex(index))) || !matches(query.script_type === "type" ? output.type : output.lock, query.script, mode) ||
            other && !matches(query.script_type === "type" ? output.lock : output.type, other, "prefix")) return [];
        return [{ out_point: { tx_hash: tx.hash, index: ccc.numToHex(index) }, output, output_data: tx.outputs_data[index] }];
      })) };
    }
    case "get_transactions": {
      const [query, order, , cursor] = params;
      if (cursor) return { objects: [], last_cursor: cursor };
      const rows = blocks.flatMap(tx => {
        const sides: [string, string][] = [];
        tx.inputs.forEach((input, at) => { const origin = txs.get(input.previous_output.tx_hash)?.tx.outputs[Number(BigInt(input.previous_output.index))] as any;
          if (matches(origin?.lock, query.script, "exact")) sides.push(["input", ccc.numToHex(at)]); });
        tx.outputs.forEach((output: any, at) => { if (matches(output.lock, query.script, "exact")) sides.push(["output", ccc.numToHex(at)]); });
        return !sides.length ? [] as any[] : query.group_by_transaction ? [{ tx_hash: tx.hash, cells: sides }] : sides.map(([io_type]) => ({ tx_hash: tx.hash, io_type }));
      });
      return { objects: order === "desc" ? rows.reverse() : rows, last_cursor: "0x1" };
    }
  }
  throw Error("Unexpected " + method);
};
const cell = (hash: string, index: number): OrderCell => {
  const tx = txs.get(hash)!.tx, { capacity, lock, type } = tx.outputs[index] as any;
  const script = (raw: any) => ccc.Script.from({ codeHash: raw.code_hash, hashType: raw.hash_type, args: raw.args });
  return { outPoint: { txHash: hash, index: ccc.numToHex(index) }, capacity: BigInt(capacity), lock: script(lock), type: type ? script(type) : undefined, data: tx.outputs_data[index] };
};
let seed = 0;
/** Fund a wallet with one plain cell, and one token cell when asked. */
function fund(owner: ccc.Script, tokens = 0n) {
  const outputs = [{ lock: owner, capacity: 5_000n * unit }, ...(tokens ? [{ lock: owner, type: token, capacity: 200n * unit }] : [])];
  const hash = commit(ccc.Transaction.from({ inputs: [{ previousOutput: { txHash: h(5_000 + seed++), index: 0 } }], outputs, outputsData: ["0x", ...(tokens ? [le(tokens)] : [])] }));
  return outputs.map((_, at) => cell(hash, at));
}
const run = async (owner: ccc.Script, operation: ExchangeOperation) =>
  commit((await prepareExchangeOperation(rpc, manifest, operation, { owner, walletBlocked: new Set(), collectorBlocked: new Set() })).review.tx);
const find = (owner = maker, known: ccc.Script[] = []) => discoverPositions(rpc, manifest, owner.hash(), known);
const amounts = (rows: Awaited<ReturnType<typeof find>>) => rows.map(({ book, tokens, levels }) => [book, tokens, levels.map(level => level.remaining)]);

fund(maker, 1_000n);
assert.deepEqual(await find(), []);

// A single buy order, then filled completely by another wallet. Its tokens wait in a payment only the maker can collect.
const bid = await run(maker, { action: "post", book: "standalone", type: token, levels: [{ side: "bid", quantity: 100n, quote: 50n * unit }] });
assert.deepEqual(amounts(await find(maker, [token])), [["standalone", 0n, [100n]]]);
assert.deepEqual(amounts(await find(taker, [token])), []);
const opened = (hash: string) => { const raw = txs.get(hash)!.tx; return { ...cell(hash, 0), opening: "0x" + raw.witnesses.find(w => w.startsWith("0x42324f52"))!.slice(10) }; };
const sweep = (fills: Parameters<typeof buildFundedSweep>[0]["fills"]) => commit(buildFundedSweep({ owner: taker, deps: [], wallet: fund(taker, 500n), fee: 1_000n, codeHash: manifest.codes.standalone.codeHash, fills }).tx);
sweep([{ cell: opened(bid), type: token, quantity: 100n }]);
const [filled] = await find();
assert.deepEqual(amounts([filled]), [["standalone", 100n, [0n]]], "a filled buy order still holds the tokens it bought");
assert.equal(filled.root.txHash, bid);
assert.equal(filled.type?.hash(), token.hash());
await run(maker, { action: "exit", book: "standalone", type: token, root: filled.root });
assert.deepEqual(await find(), []);

// A vault sold out at every price keeps the CKB it earned.
const vault = await run(maker, { action: "post", book: "vault", type: token, levels: [{ side: "ask", quantity: 200n, quote: 40n * unit }] });
const scope = { genesis: manifest.genesis, codeHash: manifest.codes.vault.codeHash, type: token };
const live = await recoverMakerVault(rpc, { ...scope, root: { txHash: vault, index: "0x0" } });
const before = (await find())[0];
assert.deepEqual(amounts([before]), [["vault", 200n, [200n]]]);
commit(buildVaultSweep({ owner: taker, deps: [], wallet: fund(taker), fee: 1_000n, codeHash: scope.codeHash, type: token, fills: [{ live, quantities: [200n] }] }).tx);
const [sold] = await find();
assert.deepEqual(amounts([sold]), [["vault", 0n, [0n]]], "a sold out vault stays visible");
assert.equal(sold.capacity - before.capacity, 40n * unit);
const exit = await run(maker, { action: "exit", book: "vault", type: token, root: sold.root });
assert.deepEqual(await find(), []);

// A buy order for a token nobody has named yet is reported, not dropped.
await run(maker, { action: "post", book: "standalone", type: unseen, levels: [{ side: "bid", quantity: 5n, quote: unit }] });
const [unnamed] = await find();
assert.equal(unnamed.type, undefined);
assert.equal(unnamed.asset, unseen.hash());

// Cells that only imitate an order are ignored. A node that stops answering is an error, never an empty list.
commit(ccc.Transaction.from({ inputs: [{ previousOutput: { txHash: h(8_000), index: 0 } }], outputsData: [le(5n), "0x"], outputs: [
  { lock: { codeHash: scope.codeHash, hashType: "data1", args: "0x03" + "ab".repeat(32) }, type: token, capacity: 500n * unit },
  { lock: { codeHash: manifest.codes.standalone.codeHash, hashType: "data1", args: "0x0200" + "cd".repeat(32) }, capacity: 500n * unit }] }));
assert.equal((await find()).length, 1);
broken = "get_transaction";
await assert.rejects(find(), /node failure/);
broken = "";

// The same chain yields the wallet's history with no Brant records at all.
const history = await chainActivity(rpc, manifest, maker);
assert.deepEqual(history.filter(row => row.detail).map(row => row.detail!.action), ["exit", "exit"]);
const closed = history.find(row => row.txHash === exit)!.detail!;
assert.equal(closed.market, token.hash());
assert.equal(BigInt(closed.released!), sold.capacity);
console.log("Owner positions include filled orders and sold out vaults");
