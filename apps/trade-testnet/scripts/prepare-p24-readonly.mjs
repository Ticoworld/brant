import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { cccA } from "@ckb-ccc/core/advanced";
import { resolvePudgeJoyIdCandidate } from "../lib/v2-engine/pudge-joyid-candidate.ts";
import { resolvePudgeOmniDeps } from "../lib/v2-engine/pudge-omnilock.ts";
import { PUDGE_GATE2_GENESIS } from "../lib/v2-engine/pudge-public-registry.ts";

const endpoint = "https://testnet.ckb.dev/";
const client = new ccc.ClientPublicTestnet({ url: endpoint, fallbacks: [] });
const out = process.argv[2];
if (!out) throw Error("Pass the path for a new read-only Pudge report");
async function rpc(method, params = []) {
  const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(15000) });
  const body = await response.json();
  if (body.error || !response.ok) throw Error(`${method}: ${body.error?.message ?? response.status}`);
  return body.result;
}
const script = value => ccc.Script.from({ codeHash: value.code_hash, hashType: value.hash_type, args: value.args });
const rpcPoint = value => ({ tx_hash: value.txHash, index: ccc.numToHex(value.index) });
assert.equal(await rpc("get_block_hash", ["0x0"]), PUDGE_GATE2_GENESIS);
const tip = await rpc("get_tip_header");
const read = async dep => {
  const [cell, receipt] = await Promise.all([client.getCellLiveNoCache(dep.outPoint, true), client.getTransaction(dep.outPoint.txHash)]);
  assert(cell && receipt?.status === "committed" && receipt.blockNumber !== undefined);
  assert.equal((await client.getHeaderByNumberNoCache(receipt.blockNumber))?.hash, receipt.blockHash);
  return { ...dep, typeHash: cell.cellOutput.type?.hash() ?? null, dataHash: ccc.hashCkb(cell.outputData), data: cell.outputData };
};
const known = value => client.getKnownScript(ccc.KnownScript[value]);
const [joy, omni, secp, sudt, xudt] = await Promise.all([
  resolvePudgeJoyIdCandidate(client), resolvePudgeOmniDeps(client), known("Secp256k1Blake160"), known("SUdt"), known("XUdt"),
]);
const depGroup = await read(secp.cellDeps[0].cellDep);
assert.equal(depGroup.data.length, 154);
const group = ccc.bytesFrom(depGroup.data);
assert.equal(group[0], 2);
const secpMembers = await Promise.all([4, 40].map(offset => read({ outPoint: ccc.OutPoint.fromBytes(group.slice(offset, offset + 36)), depType: "code" })));
assert(secpMembers.some(x => x.typeHash === secp.codeHash && x.dataHash === "0x709f3fda12f561cfacf92273c57a98fede188a3f1a59b1f888d113f9cce08649"));
assert(secpMembers.some(x => !x.typeHash && x.dataHash === "0x9799bee251b975b82c45a02154ce28cec89c5853ecc14d12b7b8cccfc19e0af4"));
const tokens = await Promise.all([[sudt, "0xe1e354d6d643ad42724d40967e334984534e0367405c5ae42a9d7d63d77df419"],
  [xudt, "0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95"]].map(async ([description, dataHash]) => {
  const dep = await read((await client.getCellDeps(...description.cellDeps))[0]);
  assert.equal(dep.typeHash, description.codeHash);
  assert.equal(dep.dataHash, dataHash);
  return dep;
}));
const omitData = ({ data: _, ...value }) => value;
const publication = await rpc("get_transaction", ["0xbfa09c0f795c32a5d409b750f5c505f9ca4cb0b1d5685955dffb404ca1dae175"]);
assert.equal(publication.tx_status.status, "committed");
assert.equal(await rpc("get_block_hash", [publication.tx_status.block_number]), publication.tx_status.block_hash);
const deployer = publication.transaction.outputs[5].lock;
assert.equal(script(deployer).codeHash, secp.codeHash);
const available = [];
let cursor = null;
for (;;) {
  const page = await rpc("get_cells", [{ script: deployer, script_type: "lock", script_search_mode: "exact", with_data: true }, "asc", "0x64", cursor]);
  if (!page.objects.length) break;
  assert(page.last_cursor && cursor !== page.last_cursor);
  cursor = page.last_cursor;
  for (const item of page.objects) {
    if (item.output.type || item.output_data !== "0x") continue;
    const row = await rpc("get_live_cell", [item.out_point, true]);
    if (row.status === "live" && !row.cell.output.type && row.cell.data.content === "0x" &&
        script(row.cell.output.lock).eq(script(deployer))) available.push({ outPoint: item.out_point, capacity: row.cell.output.capacity });
  }
}
const buyHash = "0xf467f58cbe73716a0b4f9c01666d6e36fb3db4b8eca561b748146f3cbad25ec1";
const buy = await rpc("get_transaction", [buyHash]);
assert.equal(buy.tx_status.status, "committed");
assert.equal(await rpc("get_block_hash", [buy.tx_status.block_number]), buy.tx_status.block_hash);
const buyInputs = await Promise.all(buy.transaction.inputs.map(async ({ previous_output: point }) => {
  const origin = await rpc("get_transaction", [point.tx_hash]);
  assert.equal(origin.tx_status.status, "committed");
  return origin.transaction.outputs[Number(BigInt(point.index))];
}));
const sum = outputs => outputs.reduce((n, x) => n + BigInt(x.capacity), 0n);
const market = buyInputs[0];
const gross = BigInt(buy.transaction.outputs[0].capacity) - BigInt(market.capacity);
const custody = data => ccc.numLeFromBytes(ccc.bytesFrom(data).slice(0, 16));
const priorCustody = buy.transaction.inputs[2].previous_output;
const prior = await rpc("get_transaction", [priorCustody.tx_hash]);
const acquired = custody(buy.transaction.outputs_data[2]) - custody(prior.transaction.outputs_data[Number(BigInt(priorCustody.index))]);
assert.equal(gross, 4_400_000_000n);
assert.equal(acquired, 2n);
const buyFee = sum(buyInputs) - sum(buy.transaction.outputs);
assert.equal(buyFee, 1_000_000n);
const historicalJoyHash = "0x39feeb23fc63982d267ccc679d33c39ea343e62618ec29e9ae0dff616fb13963";
const historicalJoy = await rpc("get_transaction", [historicalJoyHash]);
assert.equal(historicalJoy.tx_status.status, "committed");
assert.equal(await rpc("get_block_hash", [historicalJoy.tx_status.block_number]), historicalJoy.tx_status.block_hash);
const joyTx = ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(historicalJoy.transaction));
const witnessIndex = 4;
const joyWitness = joyTx.getWitnessArgs(witnessIndex);
assert.match(joyWitness.lock, /^0x01/);
const template = joyTx.clone();
const bytes = ccc.bytesFrom(joyWitness.lock).length;
template.setWitnessArgsAt(witnessIndex, { ...joyWitness, lock: "0x" + "00".repeat(bytes) });
assert.equal(template.toBytes().length, joyTx.toBytes().length);
assert.equal(template.estimateFee(1000n), joyTx.estimateFee(1000n));
template.setWitnessArgsAt(witnessIndex, { ...joyWitness, lock: "0x" + "00".repeat(969) });
assert.equal(await rpc("get_block_hash", [tip.number]), tip.hash);
const report = {
  genesis: PUDGE_GATE2_GENESIS, tip, endpoint,
  feeRate: await rpc("tx_pool_info").then(pool => pool.min_fee_rate),
  deps: { secp: omitData(depGroup), secpMembers: secpMembers.map(omitData),
    omni: omitData(await read(omni[1])), joy, tokens: tokens.map(omitData) },
  deployer: { source: publication.transaction.hash, address: new ccc.Address(script(deployer), "ckt").toString(),
    lockHash: script(deployer).hash(), plainLiveCells: available, totalShannons: available.reduce((n, cell) => n + BigInt(cell.capacity), 0n) },
  incident: { txHash: buyHash, block: buy.tx_status.block_number, blockHash: buy.tx_status.block_hash,
    acquired, gross, networkFee: buyFee },
  historicalJoyFeeSizing: { txHash: historicalJoyHash, witnessIndex, lockBytes: bytes,
    signedBytes: joyTx.toBytes().length, requiredFeeAt1000: joyTx.estimateFee(1000n),
    estimatedFeeAt969ByteHeadroom: template.estimateFee(1000n) },
};
writeFileSync(out, JSON.stringify(report, (_, value) => typeof value === "bigint" ? value.toString() : value, 2) + "\n", { flag: "wx" });
