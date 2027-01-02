import assert from "node:assert/strict";
import { batchedRpc, cachedChainReader, withDeadline } from "../lib/v2-engine/exchange-chain.ts";

const hash = (height: number, fork = "a") => "0x" + fork.repeat(8) + height.toString(16).padStart(56, "0");
const hex = (value: number) => "0x" + value.toString(16);
let clock = 0, tip = 10, index = 10, fork = (height: number) => "a";
const calls: string[] = [], committed = new Map<string, number>([["tx1", 5]]), live = new Map([["cell", "live"]]);
const node = async (method: string, params: any[] = []): Promise<any> => {
  calls.push(method);
  const at = (height: number) => hash(height, fork(height));
  if (method === "get_tip_header") return { number: hex(tip), hash: at(tip) };
  if (method === "get_indexer_tip") return { block_number: hex(index), block_hash: at(index) };
  if (method === "get_block_hash") return Number(params[0]) <= tip ? at(Number(params[0])) : null;
  if (method === "get_transaction") {
    const height = committed.get(params[0]);
    return height === undefined ? { tx_status: { status: "pending" } } :
      { transaction: { hash: params[0] }, tx_status: { status: "committed", block_number: hex(height), block_hash: at(height) } };
  }
  if (method === "get_live_cell") return { status: live.get(params[0]) };
  if (method === "get_cells") return { objects: [tip] };
  if (method === "get_block") return { header: { hash: params[0] } };
  return method;
};
const rpc = cachedChainReader(node, { tipAgeMs: 1_000, now: () => clock });
const count = async (run: () => Promise<unknown>) => { calls.length = 0; await run(); return calls.slice(); };

await rpc("get_transaction", ["tx1"]);
assert.deepEqual(await count(async () => { await rpc("get_transaction", ["tx1"]); await rpc("get_tip_header"); }), [], "one view reuses committed reads");
await rpc("get_transaction", ["tx2"]);
assert.deepEqual(await count(() => rpc("get_transaction", ["tx2"])), ["get_transaction"], "pending transactions are never reused");

// Live state is valid for one tip. Committed state survives a proven extension.
assert.equal((await rpc("get_live_cell", ["cell", true])).status, "live");
live.set("cell", "unknown"); tip = index = 11; clock += 2_000;
assert.equal((await rpc("get_live_cell", ["cell", true])).status, "unknown", "a new block invalidates live cells");
assert.deepEqual(await count(() => rpc("get_transaction", ["tx1"])), [], "the extended chain keeps committed history");
assert.deepEqual(await count(() => rpc("get_live_cell", ["cell", true, true])), ["get_live_cell"], "transaction pool reads reach the node");

// The view follows the indexer for a short lag, then reports the lag.
tip = 12; clock += 2_000;
assert.equal((await rpc("get_tip_header")).hash, hash(11));
tip = 14; clock += 2_000;
assert.equal((await rpc("get_tip_header")).hash, hash(14));
assert.notEqual((await rpc("get_indexer_tip")).block_hash, hash(14));
assert.deepEqual(await count(async () => { await rpc("get_cells", ["q"]); await rpc("get_cells", ["q"]); }), ["get_cells", "get_cells"], "a lagging index is not reused");

// A lagging balanced node keeps the verified view.
index = 14; clock += 2_000; await rpc("get_tip_header");
tip = index = 11; clock += 2_000;
assert.equal((await rpc("get_tip_header")).hash, hash(14));

// A reorganization discards every canonical conclusion, including at equal height.
tip = index = 14; fork = height => height >= 5 ? "b" : "a"; committed.delete("tx1"); clock += 2_000;
assert.equal((await rpc("get_transaction", ["tx1"])).tx_status.status, "pending", "a reorganized transaction is read again");
assert.equal(await rpc("get_block_hash", [hex(5)]), hash(5, "b"));
committed.set("tx1", 9); await rpc("get_transaction", ["tx1"]);
tip = index = 16; fork = height => height >= 8 ? "c" : height >= 5 ? "b" : "a"; clock += 2_000;
assert.equal((await rpc("get_transaction", ["tx1"])).tx_status.block_hash, hash(9, "c"), "a longer fork also discards history");
assert.deepEqual(await count(async () => { await rpc("get_block", ["h"]); await rpc("get_block", ["h"]); }), ["get_block"]);

// Batches keep call order, isolate errors and never combine a submission.
const sent: string[][] = [];
const batched = batchedRpc(async group => {
  sent.push(group.map(call => call.method));
  return group.map(call => call.method === "bad" ? { error: "no" } : { result: call.method });
}, 3);
const results = await Promise.allSettled(["a", "bad", "c", "d", "send_transaction"].map(method => batched(method, [])));
assert.deepEqual(results.map(row => row.status), ["fulfilled", "rejected", "fulfilled", "fulfilled", "fulfilled"]);
assert.deepEqual(sent, [["send_transaction"], ["a", "bad", "c"], ["d"]]);
// One response that never arrives must not block the readers that come after it.
let stalled = true;
const answers: Record<string, unknown> = { get_tip_header: { number: "0x5", hash: "0x55" }, get_indexer_tip: { block_number: "0x5", block_hash: "0x55" } };
const reader = cachedChainReader(batchedRpc(calls => withDeadline(50, () => stalled ? new Promise(() => {}) :
  Promise.resolve(calls.map(({ method }) => ({ result: answers[method] }))))));
const waiting = await Promise.allSettled([reader("get_tip_header"), reader("get_indexer_tip")]);
assert(waiting.every(row => row.status === "rejected" && /not responding/.test(String(row.reason))));
stalled = false;
assert.deepEqual(await reader("get_tip_header"), answers.get_tip_header);
console.log("PASS exchange chain reader: reuse, pool reads, index lag, reorganizations and batching");
