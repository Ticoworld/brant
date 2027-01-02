import assert from "node:assert/strict";
import { bestRoute, curveSpot, routeImpactBps, type BookLevel } from "../lib/v2-engine/exchange-route.ts";

const unit = 100_000_000n, point = (id: string) => ({ txHash: "0x" + id.repeat(64), index: "0x0" });
const level = (id: string, side: "ask" | "bid", total: bigint, quote: bigint, extra: Partial<BookLevel> = {}): BookLevel =>
  ({ book: "vaultFee", side, root: point(id), outPoint: point(id), position: 0, total, remaining: total, quote, ...extra });
const terms = { supply: 1_000_000n * unit, linearReserve: 10_000n * unit, quadraticReserve: 0n, capacityFloor: 1n };
const curve = { terms, inventory: terms.supply };

// A budget always covers price and trade fee, and leaves less than one further token unit on a deep curve.
for (const budget of [1n, 2n, 3n, 999n, unit, 20n * unit, 250n * unit + 7n]) {
  const route = bestRoute({ side: "buy", amount: budget, curve, curveFees: true, asks: [], bids: [] });
  if (!route) { assert.ok(budget < 10n); continue; }
  assert.ok(route.gross + route.fee <= budget, `budget ${budget} is a maximum`);
  assert.ok(budget - route.gross - route.fee <= 4n, `budget ${budget} is used`);
}
assert.equal(curveSpot(terms, terms.supply, unit), unit / 100n);

// Sweeps use the best prices first, respect partial fills, and group levels held by one vault.
const asks = [level("a", "ask", 10n * unit, 20n * unit), level("a", "ask", 10n * unit, 30n * unit, { position: 1 }), level("b", "ask", 5n * unit, 50n * unit)];
const buy = bestRoute({ side: "buy", amount: 41n * unit, asks, bids: [] })!;
assert.equal(buy.fills.length, 1);
assert.deepEqual(buy.fills[0].positions.map(row => row.position), [0, 1]);
assert.equal(buy.fills[0].positions[0].quantity, 10n * unit);
assert.ok(buy.gross + buy.fee <= 41n * unit && 41n * unit - buy.gross - buy.fee <= 4n);
assert.ok(routeImpactBps(buy) > 0);

// Sales fill completely or not at all, at the best total after fees.
const bids = [level("c", "bid", 4n * unit, 8n * unit), level("d", "bid", 4n * unit, 4n * unit), level("e", "bid", 4n * unit, 8n * unit, { book: "vault" })];
assert.equal(bestRoute({ side: "sell", amount: 9n * unit, asks: [], bids }), undefined);
assert.equal(bestRoute({ side: "sell", amount: 4n * unit, asks: [], bids })!.venue, "vault", "equal prices prefer the book without a trade fee");
assert.equal(bestRoute({ side: "sell", amount: 6n * unit, asks: [], bids })!.gross, 10n * unit);

// Curve custody and wallet tokens are separate balances, so each sale uses a venue that can spend it.
const sold = { terms, inventory: terms.supply - 100n * unit };
assert.equal(bestRoute({ side: "sell", amount: 4n * unit, curve: sold, asks: [], bids, custody: 4n * unit, wallet: 0n })!.venue, "curve");
assert.equal(bestRoute({ side: "sell", amount: 4n * unit, curve: sold, asks: [], bids, custody: 0n, wallet: 4n * unit })!.venue, "vault");
assert.equal(bestRoute({ side: "sell", amount: 4n * unit, curve: sold, asks: [], bids, custody: 0n, wallet: 0n }), undefined);

// A fill that would strand a worthless remainder is left for the contract to reject, never quoted.
const dust = level("f", "ask", 3n * unit, 2n);
const route = bestRoute({ side: "buy", amount: 2n, asks: [{ ...dust, book: "vault" }], bids: [] });
assert.ok(!route || route.fills[0].positions[0].quantity === 3n * unit);
console.log("PASS trade routing: budgets, sweeps, complete sales, balance separation and dust");
