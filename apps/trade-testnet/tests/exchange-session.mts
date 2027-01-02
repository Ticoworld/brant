import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ccc } from "@ckb-ccc/core";
import { exchangeReviewJournal } from "../lib/v2-engine/exchange-review-journal.ts";

const genesis = "0x" + "11".repeat(32), db = new DatabaseSync(":memory:");
const owner = ccc.Script.from({ codeHash: "0x" + "22".repeat(32), hashType: "type", args: "0x" + "33".repeat(20) });
const protocol = ccc.Script.from({ codeHash: "0x" + "44".repeat(32), hashType: "data1", args: "0x" });
const live = new Set<string>(["all"]);
const journal = exchangeReviewJournal(db, async (method, params: any) =>
  method === "get_live_cell" ? { status: live.has("all") || live.has(params[0].tx_hash) ? "live" : "unknown" } : undefined, genesis);
const cell = (id: number, lock: ccc.Script) => ({ outPoint: { txHash: "0x" + id.toString(16).padStart(64, "0"), index: "0x0" },
  lock, capacity: 1_000n * 100_000_000n, data: "0x" });
const shardA = cell(1, protocol), shardB = cell(2, protocol);
function review(shard: ReturnType<typeof cell>, funding: ReturnType<typeof cell>, salt: bigint) {
  const fee = 5_000n + salt, inputs = [shard, funding];
  const tx = ccc.Transaction.from({ inputs: inputs.map(item => ({ previousOutput: item.outPoint })),
    outputs: [{ lock: protocol, capacity: shard.capacity }, { lock: owner, capacity: funding.capacity - fee }], outputsData: ["0x", "0x"] });
  return { tx, inputs, walletIndex: 1, fee };
}
const session = (id: number) => `00000000-0000-4000-8000-${id.toString().padStart(12, "0")}`;
const reserve = (shard: ReturnType<typeof cell>, funding: ReturnType<typeof cell>, salt: bigint, tab?: number) =>
  journal.reserve(review(shard, funding, salt), owner, 1_000n, [shard.outPoint], tab ? { session: session(tab), detail: { action: "curveTrade", quantity: 5n } } : undefined);

// A refreshed quote in one tab replaces that tab's earlier review and returns its funding.
const first = reserve(shardA, cell(10, owner), 0n, 1);
assert.equal(journal.walletPoints(owner.hash()).size, 1);
assert.equal(journal.walletPoints(owner.hash(), session(1)).size, 0, "a tab may reuse the cells it holds");
assert.equal(journal.submittedPoints(owner.hash()).size, 0, "an unsigned review does not reduce the balance");
const second = reserve(shardA, cell(10, owner), 1n, 1);
assert.equal((await journal.status(first.id)).state, "released");
assert.equal((await journal.status(second.id)).state, "reviewed");

// Another tab sees the collector as held, and can still trade if nothing else is free.
assert.deepEqual([...journal.collectorHolds(owner.hash(), session(2)).held].length, 1);
assert.equal(journal.collectorHolds(owner.hash(), session(2)).submitted.size, 0);
const third = reserve(shardA, cell(11, owner), 2n, 2);
assert.equal((await journal.status(second.id)).state, "reviewed", "a shared collector does not cancel the other review");
const fourth = reserve(shardB, cell(10, owner), 3n, 2);
assert.equal((await journal.status(third.id)).state, "released");
assert.equal((await journal.status(second.id)).state, "released", "needed funding moves to the review in front of the user");

// Reviews without a session keep the strict first-come reservation.
assert.throws(() => reserve(shardA, cell(10, owner), 4n), /reserved/);
assert.throws(() => reserve(shardB, cell(12, owner), 5n), /just reserved/);

// A submitted transaction is never displaced.
db.prepare("UPDATE phase2_trade_review SET submitted=1 WHERE id=?").run(fourth.id);
db.prepare("UPDATE phase23_review SET state='submitted' WHERE id=?").run(fourth.id);
assert.equal(journal.submittedPoints(owner.hash()).size, 1);
assert.throws(() => reserve(shardA, cell(10, owner), 6n, 2), /reserved/);
assert.throws(() => reserve(shardB, cell(13, owner), 7n, 3), /just reserved/);
assert.equal(journal.collectorHolds(owner.hash(), session(3)).submitted.size, 1);

// Details make activity readable, and a stale review is detected before signing.
const entry = journal.activity(owner.hash())[0];
assert.equal(entry.detail?.action, "curveTrade");
assert.equal(entry.detail?.quantity, "5");
const ready = reserve(shardA, cell(14, owner), 8n, 4);
assert.equal((await journal.ready(ready.id)).ready, true);
live.clear();
assert.equal((await journal.ready(ready.id)).ready, false);
console.log("PASS trading sessions: replacement, takeover, submitted protection, details and readiness");
