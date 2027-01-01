import assert from "node:assert/strict";
import {readFileSync, writeFileSync} from "node:fs";
import {ccc} from "@ckb-ccc/core";
import {cccA} from "@ckb-ccc/core/advanced";
import {prepareCodeDeployment} from "../lib/v2-engine/deployment.ts";
import {exchangePointKey, pendingExchangeSpends} from "../lib/v2-engine/exchange-collectors.ts";
import {exchangeOutPoint, parseExchangeManifest, verifyExchangeManifest} from "../lib/v2-engine/exchange-manifest.ts";
import {PUDGE_GATE2_CODES, PUDGE_GATE2_GENESIS, PUDGE_GATE2_OWNER, PUDGE_GATE2_STAGE_TXS} from "../lib/v2-engine/pudge-public-registry.ts";
import {registeredRvkCustodyOutPoint} from "../lib/v2-engine/pudge-rvk-custody-dep.ts";

const [manifestFile, draftFile, outputFile, ...approvedTopUps] = process.argv.slice(2);
assert(manifestFile && draftFile, "Pass the current Phase 2 manifest and release draft");
const manifest = parseExchangeManifest(JSON.parse(readFileSync(manifestFile, "utf8")), "pudge");
const draft = JSON.parse(readFileSync(draftFile, "utf8"));
const funder = draft.funding.deployer.address;
const custodyAddress = "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq26fc4qv3v7ql6895wjt37jg9s7rzh8k8gwg8c5e";
const client = new ccc.ClientPublicTestnet({url:"https://testnet.ckb.dev/", fallbacks:[]});
const {script:owner} = await ccc.Address.fromString(funder, client);
const {script:custody} = await ccc.Address.fromString(custodyAddress, client);
assert.equal(owner.hash(), PUDGE_GATE2_OWNER);
assert.equal(custody.hash(), "0xb490e89c0621dd784159f1978a0533477dbbd03439557728f1053df1f5230574");

async function rpc(method, params = []) {
  const result = await fetch("https://testnet.ckb.dev/", {
    method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0", id:1, method, params}), signal:AbortSignal.timeout(35_000),
  });
  const reply = await result.json();
  if (!result.ok || reply.error) throw Error(method + " — " + (reply.error?.message ?? result.statusText));
  return reply.result;
}

const parse = value => ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(value));
const canonical = new Map();
function confirmed(hash) {
  if (!canonical.has(hash)) canonical.set(hash, (async () => {
    const {transaction, tx_status:status} = await rpc("get_transaction", [hash]);
    assert.equal(status.status, "committed", "Expected confirmed transaction " + hash);
    assert.equal(await rpc("get_block_hash", [status.block_number]), status.block_hash);
    const tx = parse(transaction);
    assert.equal(tx.hash(), hash);
    return tx;
  })());
  return canonical.get(hash);
}

function point(txHash, index) {return exchangeOutPoint({txHash, index:ccc.numToHex(index)});}
function readCell({txHash, index}) {return rpc("get_live_cell", [{tx_hash:txHash, index:ccc.numToHex(BigInt(index))}, true, true]);}
function script(lock) {return {codeHash:lock.code_hash, hashType:lock.hash_type, args:lock.args};}

const phase2 = "0x3554dbee576113943caa0cb0938cf3b2bcedb973112c60dc068a117660364dcb";
const jqt = "0xbfa09c0f795c32a5d409b750f5c505f9ca4cb0b1d5685955dffb404ca1dae175";
const pins = Object.entries(manifest.codes).map(([name, pin]) => {
  assert.equal(pin.outPoint.txHash, phase2, "Use the original, still-live Phase 2 manifest");
  return {name, family:"Phase 2", ...pin};
}).sort((a,b) => Number(BigInt(a.outPoint.index) - BigInt(b.outPoint.index)));
for (const [key, name, i] of [["market","Market",1],["custodyMarker","Custody marker",2],["marker","Market marker",3],["ownerLock","Owner lineage",4]]) {
  pins.push({name, family:"RVK", outPoint:point(PUDGE_GATE2_STAGE_TXS.code,i), dataHash:PUDGE_GATE2_CODES[key]});
}
const jqtPins = [
  ["Market","0xc0b88d13a040f2bde84e7d687bd3e76b313d296c15865b9b2d0c8fc3ce85361d"],
  ["Market marker","0x340265ca7470ba8e06112681083bbef62126c55e4b957268ffececa11a3fae22"],
  ["Custody","0xfc416250f397a83304d9a2dcb53686763ed2887b48a93b9e48b79c340309b414"],
  ["Custody marker","0x6f1bd7990691167e91fd2e2eac4b8a0997159e3ed7899c0b4722a96d7b5339f1"],
  ["Owner lineage","0x22aa07df54fc7903c26dd9a2366b2c65ab4ff5df56310601bde02fcd042f0301"],
];
jqtPins.forEach(([name, dataHash], i) => pins.push({name, family:"JQT", outPoint:point(jqt,i), dataHash}));
assert.equal(new Set(pins.map(pin => pin.dataHash)).size, 21);

const [pool, consensus, pending, rvkRestored] = await Promise.all([
  rpc("tx_pool_info"), rpc("get_consensus"), pendingExchangeSpends(rpc), readCell(registeredRvkCustodyOutPoint),
  verifyExchangeManifest(rpc, manifest),
]);
assert.equal(manifest.genesis, PUDGE_GATE2_GENESIS);
assert.equal(rvkRestored.status, "live");
assert.equal(ccc.hashCkb(rvkRestored.cell.data.content), PUDGE_GATE2_CODES.custody);
assert(custody.eq(script(rvkRestored.cell.output.lock)));
const codeCells = await Promise.all(pins.map(async pin => {
  const [live, transaction] = await Promise.all([readCell(pin.outPoint), confirmed(pin.outPoint.txHash)]);
  const index = Number(BigInt(pin.outPoint.index));
  const data = transaction.outputsData[index];
  assert.equal(live.status, "live");
  assert(!live.cell.output.type && owner.eq(script(live.cell.output.lock)));
  assert.equal(live.cell.data.content, data);
  assert.equal(ccc.hashCkb(data), pin.dataHash);
  assert(!pending.has(exchangePointKey(pin.outPoint)), "A reviewed source has a competing spend");
  return {...pin, data, bytes:ccc.bytesFrom(data).length};
}));

const approved = [
  point(registeredRvkCustodyOutPoint.txHash, 1),
  point("0x06bc0aaa49670ff3633ac14126347b48b78d3046cb0280ac4c943d075d4ba9a7", 1),
];
const excluded = new Set([
  phase2, jqt, PUDGE_GATE2_STAGE_TXS.code,
  "0xf2606f4742ca7ad6c902652f36563a5af130ebc3f08ffc2232b28ec0ad3263c0",
  "0x736a316d4ac90d4e15cf64cb2c246c64754625a2ef4a8d19c1749bc600fc172a",
]);
for (const spec of approvedTopUps) {
  const [txHash, index, extra] = spec.split(":");
  assert(!extra && !excluded.has(txHash), "Only an explicitly identified unrestricted Main top-up can be added");
  approved.push(exchangeOutPoint({txHash,index}));
}
assert.equal(new Set(approved.map(exchangePointKey)).size, approved.length);
const candidates = [];
for (const outPoint of approved) {
  const live = await readCell(outPoint);
  if (live.status !== "live" && !approvedTopUps.includes(outPoint.txHash + ":" + outPoint.index)) continue;
  assert.equal(live.status, "live");
  const previous = await confirmed(outPoint.txHash);
  const index = Number(BigInt(outPoint.index));
  assert(!pending.has(exchangePointKey(outPoint)), "A reviewed input has a competing spend");
  assert(!live.cell.output.type && live.cell.data.content === "0x" && owner.eq(script(live.cell.output.lock)));
  assert.equal(previous.outputs[index].capacity, BigInt(live.cell.output.capacity));
  candidates.push({outPoint, capacity:BigInt(live.cell.output.capacity), lock:owner, data:"0x"});
}

const secp = {...manifest.wallets.secp, depType:"depGroup"};
await Promise.all(draft.deps.secpMembers.map(async pin => {
  const live = await readCell(pin.outPoint);
  assert.equal(live.status, "live");
  assert.equal(ccc.hashCkb(live.cell.data.content), pin.dataHash);
}));
const feeRate = BigInt(pool.min_fee_rate);
const definitions = codeCells.map(({name, family, data, dataHash}) => ({name:family + " " + name, data, expectedDataHash:dataHash}));
const build = funding => prepareCodeDeployment(definitions, funding, owner, secp, feeRate, pins.map(pin => exchangePointKey(pin.outPoint)), custody);
const result = build(candidates);
// Serialize a zero-value input shape for the next funding input. This estimate
// is never exported as a wallet transaction.
const hypothetical = build([...candidates, {outPoint:point("0x" + "ff".repeat(32),0), capacity:1n, lock:owner, data:"0x"}]);
const serialize = object => JSON.stringify(object, (_, value) => typeof value === "bigint" ? value.toString() : value, 2);
const report = {status:result.status, genesis:manifest.genesis, funder, custodyAddress, contracts:pins.length,
  codeCapacity:result.outputCapacity, feeRate, available:candidates.reduce((total,item)=>total+item.capacity,0n),
  fee:result.fee, deficit:result.deficit, feeWithOneMoreInput:hypothetical.fee, inputOutPoints:candidates.map(cell=>cell.outPoint)};
if (result.status === "review") {
  assert(result.size + 4n <= BigInt(consensus.max_block_bytes));
  assert(!pool.tx_size_limit || result.size + 4n <= BigInt(pool.tx_size_limit));
  assert(outputFile, "Pass a new review file path");
  const reviewedCells = pins.map((pin, index) => ({...pin, bytes:codeCells[index].bytes, outputIndex:ccc.numToHex(index)}));
  const review = {...report, status:"unsigned-owner-review", hash:result.hash, change:result.change,
    size:result.size, selected:result.selected, secpMembers:draft.deps.secpMembers, codeCells:reviewedCells,
    transaction:cccA.JsonRpcTransformers.transactionFrom(result.transaction)};
  writeFileSync(outputFile, serialize(review) + "\n", {flag:"wx"});
}
console.log(serialize(report));
