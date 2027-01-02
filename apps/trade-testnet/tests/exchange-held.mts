import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/core";
import { heldWithTokens } from "../lib/v2-engine/exchange-held.ts";

const script = (args: string) => ccc.Script.from({ codeHash: "0x" + "9b".repeat(32), hashType: "type", args });
const raw = (value: ccc.Script) => ({ code_hash: value.codeHash, hash_type: value.hashType, args: value.args });
const owner = script("0x01"), other = script("0x02"), token = script("0x03"), unit = 100_000_000n;
const input = (lock: ccc.Script, ckb: bigint, type?: ccc.Script) => ({ lock: { ...raw(lock), codeHash: lock.codeHash, hashType: lock.hashType }, type, capacity: String(ckb * unit) });
const output = (lock: ccc.Script, ckb: bigint, type?: ccc.Script) => ({ lock: raw(lock), type: type ? raw(type) : null, capacity: "0x" + (ckb * unit).toString(16) });
const order = input(other, 155n, token), rest = output(other, 155n, token);
const held = (inputs: unknown[], outputs: unknown[]) => heldWithTokens({ inputs, walletIndex: 1, transaction: { outputs } } as never, owner);

// A first purchase stores CKB with the tokens, however many plain cells paid for it.
assert.equal(held([order, input(owner, 1000n)], [rest, output(owner, 142n, token), output(owner, 857n)]), 142n * unit);
assert.equal(held([order, input(owner, 500n), input(owner, 300n), input(owner, 200n)], [rest, output(owner, 142n, token), output(owner, 857n)]), 142n * unit);
// Adding to tokens already held stores nothing more, and a full sale stores nothing.
assert.equal(held([order, input(owner, 142n, token), input(owner, 1000n)], [rest, output(owner, 142n, token), output(owner, 999n)]), 0n);
assert.equal(held([order, input(owner, 142n, token)], [rest, output(owner, 142n)]), 0n);
console.log("PASS CKB held with tokens: first purchase, several inputs, top up and full sale");
