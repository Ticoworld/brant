// Proofs built in JavaScript must equal the ones the contracts already accept.
// - pudge-custody-history.json: every custody change of a live Pudge market, as committed on chain.
// - custody-proof-vectors.json: roots and witness digests from the native trade-v2-smt-tools binary.
//   Regenerate them with: node --experimental-strip-types tests/exchange-custody-proof.mts --native <tool path in WSL>
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { custodyProof } from "../lib/v2-engine/custody-proof.ts";

type Input = Parameters<typeof custodyProof>[0];
type Row = Input["owners"][number];
const read = (name: string) => JSON.parse(readFileSync(new URL("fixtures/" + name, import.meta.url), "utf8"));
const digest = (text: string) => ccc.hashCkb(ccc.bytesFrom(new TextEncoder().encode(text)));
const history = read("pudge-custody-history.json");

const held = new Map<string, Row>();
for (const { op, update, witness } of history.steps) {
  const proof = await custodyProof({ domain: history.domain, op, owners: [...held.values()], updates: [update] });
  assert.equal(proof.contract_witness.hex, witness);
  held.set(update.owner_lock_hash, update);
}

const row = (n: number): Row => n % 7 === 3 ? { owner_lock_hash: digest("owner" + n), balance: "0", revision: String(n), active: false } :
  { owner_lock_hash: digest("owner" + n), balance: (BigInt(digest("balance" + n)) % (1n << 90n) + 1n).toString(), revision: String(n % 5), active: true };
const cases: Input[] = [0, 1, 2, 3, 5, 9, 17, 40, 120].flatMap((count, at) => {
  const domain = { market_script_hash: digest("m" + at), xudt_type_script_hash: digest("x" + at), genesis_hash: digest("g"), custody_marker_type_hash: digest("c" + at) };
  const owners = Array.from({ length: count }, (_, n) => row(n));
  const buyer: Input = { domain, op: 1, owners, updates: [{ owner_lock_hash: digest("new" + at), balance: "77", revision: "1", active: true }] };
  if (!count) return [buyer];
  const old = owners[count >> 1], revision = (BigInt(old.revision) + 1n).toString();
  return [buyer, { domain, op: 5, owners, updates: [{ ...old, balance: "0", revision, active: false }] },
    { domain, op: 4, owners, updates: [{ ...old, balance: "5", revision, active: true }] }];
});

const native = process.argv[process.argv.indexOf("--native") + 1];
if (process.argv.includes("--native")) {
  writeFileSync(new URL("fixtures/custody-proof-vectors.json", import.meta.url), JSON.stringify(cases.map(input => {
    const run = spawnSync("wsl.exe", ["--exec", native, "proof-phase2", "-"], { input: JSON.stringify(input), encoding: "utf8", maxBuffer: 1 << 24 });
    assert.equal(run.status, 0, run.stderr);
    const out = JSON.parse(run.stdout);
    return { old: out.old_root, next: out.new_root, witness: ccc.hashCkb(out.contract_witness.hex) };
  }), null, 1));
}
const vectors = read("custody-proof-vectors.json");
assert.equal(vectors.length, cases.length);
for (const [at, input] of cases.entries()) {
  const proof = await custodyProof(input);
  assert.deepEqual({ old: proof.old_root, next: proof.new_root, witness: ccc.hashCkb(proof.contract_witness.hex) }, vectors[at], "case " + at);
}
await assert.rejects(custodyProof({ ...cases[0], updates: [...cases[0].updates, ...cases[0].updates] }), /one custody balance/);
console.log(`custody proofs match ${history.steps.length} on-chain witnesses and ${vectors.length} native vectors`);
