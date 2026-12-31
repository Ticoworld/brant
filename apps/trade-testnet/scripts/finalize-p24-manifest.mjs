import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { parseExchangeManifest, verifyExchangeManifest } from "../lib/v2-engine/exchange-manifest.ts";
import { canonicalFundedTransaction, fundedOutputOf } from "../lib/v2-engine/funded-order-recovery.ts";

const [draftPath, publication, output] = process.argv.slice(2);
if (!draftPath || !/^0x[0-9a-f]{64}$/.test(publication ?? "") || !output) {
  throw Error("Pass the draft manifest, separately committed full publication hash, and a new runtime manifest path");
}
const draft = JSON.parse(readFileSync(draftPath, "utf8"));
const normalize = ({ txHash, index }) => ({ txHash, index: ccc.numToHex(BigInt(index)) });
const pin = (dep, hashType = "type") => ({ outPoint: normalize(dep.outPoint), hashType,
  codeHash: hashType === "type" ? dep.typeHash : dep.dataHash, dataHash: dep.dataHash });
const rpc = async (method, params = []) => {
  const response = await fetch("https://testnet.ckb.dev/", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(15000) });
  const body = await response.json();
  if (!response.ok || body.error) throw Error(`${method}: ${body.error?.message ?? response.status}`);
  return body.result;
};
assert.equal(await rpc("get_block_hash", ["0x0"]), draft.genesis);
const tx = await canonicalFundedTransaction(rpc, publication);
const codes = {};
for (const item of draft.contracts) {
  const index = item.deployment.index;
  const cell = fundedOutputOf(tx, Number(BigInt(index)));
  assert(!cell.type);
  assert.equal(ccc.Script.from(cell.lock).hash(), draft.funding.deployer.lockHash);
  assert.equal(ccc.hashCkb(cell.data), item.expectedDataHash);
  assert.equal(cell.capacity, BigInt(item.occupiedShannons));
  codes[item.name] = { outPoint: { txHash: publication, index }, codeHash: item.expectedDataHash,
    dataHash: item.expectedDataHash, hashType: "data1" };
}
const xudt = draft.deps.tokens.find(dep => dep.dataHash === "0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95");
const manifest = parseExchangeManifest({
  version: 1, chain: "ckb_testnet", genesis: draft.genesis, codes, feePolicy: draft.feePolicy,
  tokens: [...draft.deps.tokens.map(dep => pin(dep)), pin(xudt, "data1")],
  wallets: { secp: { outPoint: normalize(draft.deps.secp.outPoint), dataHash: draft.deps.secp.dataHash },
    omni: pin(draft.deps.omni), joy: draft.deps.joy.map(dep => pin(dep.dep ? { ...dep, outPoint: dep.dep.outPoint } : dep)) },
}, "pudge");
await verifyExchangeManifest(rpc, manifest);
writeFileSync(output, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
