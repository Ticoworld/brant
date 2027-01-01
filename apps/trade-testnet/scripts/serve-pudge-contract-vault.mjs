import assert from "node:assert/strict";
import {existsSync, readFileSync, writeFileSync} from "node:fs";
import {createServer} from "node:http";
import {join} from "node:path";
import {ccc} from "@ckb-ccc/core";
import {cccA} from "@ckb-ccc/core/advanced";
import {exchangePointKey, pendingExchangeSpends} from "../lib/v2-engine/exchange-collectors.ts";
import {verifyInitializationSignature} from "../lib/v2-engine/initialization-signature.ts";
import {PUDGE_GATE2_GENESIS, PUDGE_GATE2_OWNER} from "../lib/v2-engine/pudge-public-registry.ts";

const [dir, filename, pinnedHash] = process.argv.slice(2);
const review = JSON.parse(readFileSync(filename, "utf8"));
const parse = raw => ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(raw));
const tx = parse(review.transaction);
const hash = tx.hash();
const client = new ccc.ClientPublicTestnet({url:"https://testnet.ckb.dev/", fallbacks:[]});
const {script:owner} = await ccc.Address.fromString(review.funder, client);
const {script:custody} = await ccc.Address.fromString(review.custodyAddress, client);
const inputTotal = review.selected.reduce((total, input) => total + BigInt(input.capacity), 0n);
assert.equal(review.status, "unsigned-owner-review");
assert.equal(pinnedHash, hash);
assert.equal(review.hash, hash);
assert.equal(review.genesis, PUDGE_GATE2_GENESIS);
assert.equal(owner.hash(), PUDGE_GATE2_OWNER);
assert.equal(custody.hash(), "0xb490e89c0621dd784159f1978a0533477dbbd03439557728f1053df1f5230574");
assert.equal(tx.inputs.length, review.selected.length);
assert(tx.inputs.every((input,i) => input.previousOutput.eq(review.selected[i].outPoint) && input.since === 0n));
assert.equal(tx.outputs.length, review.codeCells.length + 1);
assert.equal(review.codeCells.length, 21);
assert.equal(tx.outputs.at(-1).capacity, BigInt(review.change));
assert(tx.outputs.at(-1).lock.eq(owner) && tx.outputsData.at(-1) === "0x");
assert(tx.outputs.every(output => !output.type));
assert.equal(inputTotal - tx.getOutputsCapacity(), BigInt(review.fee));
assert.equal(tx.getOutputsCapacity() - BigInt(review.change), BigInt(review.codeCapacity));
const sourceKeys = new Set(review.codeCells.map(cell => exchangePointKey(cell.outPoint)));
assert.equal(sourceKeys.size, review.codeCells.length);
assert(tx.inputs.every(input => !sourceKeys.has(exchangePointKey(input.previousOutput))));
for (const [i, code] of review.codeCells.entries()) {
  assert.equal(code.outputIndex, ccc.numToHex(i));
  assert(tx.outputs[i].lock.eq(custody));
  assert.equal(ccc.hashCkb(tx.outputsData[i]), code.dataHash);
}
const secp = await client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);
const [secpDep] = await client.getCellDeps(secp.cellDeps);
assert(tx.cellDeps.length === 1 && tx.cellDeps[0].eq(secpDep));

async function rpc(method, params = []) {
  const response = await fetch("https://testnet.ckb.dev/", {
    method:"POST", headers:{"content-type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0", id:1, method, params}), signal:AbortSignal.timeout(35_000),
  });
  const reply = await response.json();
  if (!response.ok || reply.error) throw Error(method + " — " + (reply.error?.message ?? response.statusText));
  return reply.result;
}
function readCell({txHash,index}) {return rpc("get_live_cell", [{tx_hash:txHash,index}, true, true]);}
function liveLock(live) {
  assert.equal(live.status, "live", "A reviewed cell is unavailable");
  const {lock} = live.cell.output;
  return {codeHash:lock.code_hash, hashType:lock.hash_type, args:lock.args};
}
async function verifySources() {
  await Promise.all(review.codeCells.map(async (pin,i) => {
    const live = await readCell(pin.outPoint);
    assert(owner.eq(liveLock(live)) && !live.cell.output.type);
    assert.equal(live.cell.data.content, tx.outputsData[i]);
  }));
}
async function fresh() {
  const [genesis, pool, pending] = await Promise.all([rpc("get_block_hash", ["0x0"]), rpc("tx_pool_info"), pendingExchangeSpends(rpc)]);
  assert.equal(genesis, PUDGE_GATE2_GENESIS);
  assert(tx.estimateFee(BigInt(pool.min_fee_rate)) <= BigInt(review.fee), "Pudge minimum fee changed");
  assert(!pool.tx_size_limit || BigInt(tx.toBytes().length + 4) <= BigInt(pool.tx_size_limit), "Pudge transaction size limit changed");
  assert([...sourceKeys].every(key => !pending.has(key)), "A source dependency has a competing spend");
  await Promise.all([
    verifySources(),
    ...review.selected.map(async input => {
      const live = await readCell(input.outPoint);
      assert(owner.eq(liveLock(live)) && !live.cell.output.type && live.cell.data.content === "0x");
      assert.equal(BigInt(live.cell.output.capacity), BigInt(input.capacity));
      assert(!pending.has(exchangePointKey(input.outPoint)), "A reviewed input has a competing spend");
    }),
    ...[{outPoint:secpDep.outPoint, dataHash:"0xf66ca3517241864672b7f47d093aec4d6d4d07824068993eacd728eb9078e236"},
      ...review.secpMembers].map(async pin => {
      const live = await readCell({...pin.outPoint,index:ccc.numToHex(pin.outPoint.index)});
      assert.equal(live.status,"live");
      assert.equal(ccc.hashCkb(live.cell.data.content),pin.dataHash);
    }),
  ]);
}

const attempt = join(dir,"contract-vault-attempt.json");
const receiptFile = join(dir,"contract-vault-confirmed.json");
async function reconcile() {
  const status = (await rpc("get_transaction",[hash,"0x1"]))?.tx_status;
  if (status?.status !== "committed") return "Signature saved. Waiting for the Pudge receipt";
  assert.equal(await rpc("get_block_hash",[status.block_number]), status.block_hash);
  const [cells] = await Promise.all([
    Promise.all(review.codeCells.map(async (pin,i) => {
      const replacement = {txHash:hash,index:pin.outputIndex};
      const live = await readCell(replacement);
      assert(custody.eq(liveLock(live)) && !live.cell.output.type);
      assert.equal(live.cell.data.content, tx.outputsData[i]);
      assert.equal(ccc.hashCkb(live.cell.data.content), pin.dataHash);
      assert.equal(BigInt(live.cell.output.capacity), tx.outputs[i].capacity);
      return {...pin,replacement};
    })),
    verifySources(),
  ]);
  if (!existsSync(receiptFile)) {
    writeFileSync(receiptFile, JSON.stringify({genesis:review.genesis, hash, blockNumber:status.block_number, blockHash:status.block_hash, cells}, null, 2) + "\n", {flag:"wx"});
  }
  return "All 21 copies are confirmed and byte-identical. All 21 original cells are still live";
}

const host = "127.0.0.1:3169";
const origin = "http://" + host;
const assets = new Map([["/",["text/html; charset=utf-8","index.html"]],["/signer.js",["text/javascript; charset=utf-8","signer.js"]]]
  .map(([path,[type,file]]) => [path,{type,bin:readFileSync(join(dir,file))}]));
const json = (res, status, value) => res.writeHead(status, {"Content-Type":"application/json"}).end(JSON.stringify(value));
createServer(async (req,res) => {
  res.setHeader("Cache-Control","no-store");
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("Content-Security-Policy","frame-ancestors 'none'");
  if (req.headers.host !== host) return json(res,400,{error:"Use the local Contract Vault URL"});
  try {
    const asset = req.method === "GET" && assets.get(req.url);
    if (asset) return res.writeHead(200,{"Content-Type":asset.type}).end(asset.bin);
    if (req.method === "GET" && req.url === "/review") {
      const attempted = existsSync(attempt);
      const message = attempted ? await reconcile() : undefined;
      if (!attempted) await fresh();
      return json(res,200,{...review,attempted,message});
    }
    if (req.method === "POST" && req.url === "/submit" && req.headers.origin === origin) {
      assert(!existsSync(attempt),"Reconcile the recorded approval before any retry");
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        assert(body.length <= 2 * Number(review.size) + 64_000,"Unexpected wallet response size");
      }
      const signed = parse(JSON.parse(body));
      verifyInitializationSignature(tx,signed,tx.inputs.map(() => ({lock:owner})),0,owner.hash());
      await fresh();
      const raw = cccA.JsonRpcTransformers.transactionFrom(signed);
      const estimate = await rpc("estimate_cycles",[raw]);
      assert(BigInt(estimate.cycles) > 0n);
      writeFileSync(attempt,JSON.stringify({hash,transaction:raw,cycles:estimate.cycles,at:new Date().toISOString()},null,2) + "\n",{flag:"wx"});
      assert.equal(await rpc("send_transaction",[raw,"passthrough"]),hash);
      return json(res,200,{hash});
    }
    return json(res,404,{error:"Endpoint unavailable"});
  } catch (error) {
    return json(res,409,{error:error.message});
  }
}).listen(3169,"127.0.0.1",() => console.log(origin + " · " + hash));
