import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { activeFixedTradeFunding, fixedTradeReservations } from "../lib/v2-engine/fixed-trade-reservations.ts";

const hash = (byte: string) => "0x" + byte.repeat(32);
const scope = { genesis: hash("11"), owner: hash("22") };
const first = { txHash: hash("33"), index: "0x0" };
const second = { txHash: hash("44"), index: "0x1" };
const db = new DatabaseSync(":memory:");
try {
  db.exec("CREATE TABLE atomic_launch_funding(point TEXT PRIMARY KEY, market TEXT NOT NULL)");
  const reserve = fixedTradeReservations(db);
  const earlier = reserve.reserve(scope, hash("55"), [first, second]);
  assert.equal(activeFixedTradeFunding(db, scope.genesis, scope.owner).length, 2);
  assert.throws(() => reserve.reserve(scope, hash("66"), [second]), /reserved/);
  db.prepare("UPDATE phase2_trade_review SET expires_at=0 WHERE id=?").run(earlier.id);
  assert.equal(reserve.points(scope).size, 0);
  assert.throws(() => reserve.markSubmitted(earlier), /expired/);

  db.prepare("INSERT INTO atomic_launch_funding VALUES (?, ?)").run(`${scope.genesis}:${first.txHash}:0`, hash("77"));
  assert.throws(() => reserve.reserve(scope, hash("66"), [first, second]), /reserved/);
  assert.equal(reserve.points(scope).size, 0);
  const pending = reserve.reserve(scope, hash("66"), [second]);
  reserve.markSubmitted(pending);
  db.prepare("UPDATE phase2_trade_review SET expires_at=0 WHERE id=?").run(pending.id);
  assert.equal(reserve.points(scope).size, 1);
  assert.equal(reserve.points(scope, pending).size, 0);
  assert.throws(() => reserve.releaseUnsigned(pending), /reconciliation/);
  assert.equal(await reserve.reconcile(pending, async method => method === "get_block_hash" ? hash("99") : null), false);
  assert.equal(reserve.points(scope).size, 1);
} finally {
  db.close();
}
console.log("Phase 2 funding reservations: conflicts, expiry and pending reconciliation passed");
