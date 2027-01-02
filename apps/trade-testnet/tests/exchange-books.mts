/** A funded buy order holds CKB and no tokens. It must be listed like any other order.
 * The fixture replays public Pudge responses read while order 0xa64d263f…99a4 was live. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readBooks } from "../lib/v2-engine/exchange-view.ts";

const { manifest, type, root, calls } = JSON.parse(readFileSync(new URL("./fixtures/pudge-single-buy-order.json", import.meta.url), "utf8"));
const rpc = async (method: string, params: unknown[] = []) => {
  const key = JSON.stringify([method, params]);
  assert(key in calls, `The fixture has no response for ${key}`);
  return structuredClone(calls[key]);
};
const book = await readBooks(rpc, manifest, type);
assert.equal(book.complete, true);
assert.equal(book.asks.length, 0);
assert.equal(book.bids.length, 1);
const [bid] = book.bids;
assert.equal(bid.book, "standaloneFee");
assert.equal(bid.outPoint.txHash, root);
assert.equal(bid.total, 1_000_000_000n);
assert.equal(bid.remaining, 1_000_000_000n);
assert.equal(bid.quote, 8_000_000n);
assert.equal(bid.capacity, 15_608_000_000n);
assert.equal(bid.tokens, 0n);
console.log("PASS: a single buy order is listed with its CKB and no tokens");
