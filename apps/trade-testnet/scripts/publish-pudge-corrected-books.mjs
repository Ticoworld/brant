/** Publishes the four order contracts with the corrected Pudge xUDT type hash. Owner signature required.
 *   prepare <manifest> <release draft> <build directory> <new review file>
 *   serve   <review file> <transaction hash> <signing directory>
 *   stage   <manifest> <confirmed receipt> <new manifest file>
 * Prepare reads the chain only. Serve submits nothing except the owner's signature of that exact transaction. */
import assert from "node:assert/strict";
import {existsSync, readFileSync, writeFileSync} from "node:fs";
import {createServer} from "node:http";
import {join} from "node:path";
import {ccc} from "@ckb-ccc/core";
import {cccA} from "@ckb-ccc/core/advanced";
import {prepareCodeDeployment} from "../lib/v2-engine/deployment.ts";
import {exchangePointKey, pendingExchangeSpends} from "../lib/v2-engine/exchange-collectors.ts";
import {discoverExchangeFunding} from "../lib/v2-engine/exchange-funding.ts";
import {parseExchangeManifest, verifyExchangeManifest} from "../lib/v2-engine/exchange-manifest.ts";
import {verifyInitializationSignature} from "../lib/v2-engine/initialization-signature.ts";
import {PUDGE_GATE2_ANCHOR, PUDGE_GATE2_GENESIS, PUDGE_GATE2_OWNER, PUDGE_GATE2_STAGE_TXS} from "../lib/v2-engine/pudge-public-registry.ts";
import {contractVaultRpc as rpc} from "./pudge-contract-vault-rpc.mjs";

const books = [
  ["standaloneFee", "funded_order_fee", "0xe1900470e4a634aba27fe571e2c7f29262b23334c2f339c3d65c9568f01942b7"],
  ["vaultFee", "maker_vault_fee", "0xcbc2c3883f3e35a9bb03d14a4f858fd4c1c43c9b144256293dda2bf4408bc327"],
  ["standalone", "funded_order", "0x17f391dbf89c8c911d6a1150fc90b7c7a050694b362cd5711ac0d403144ae3da"],
  ["vault", "maker_vault", "0x7d597481813476a489f1a8ad32d9645ccc5a00b180e0ea79c1192a342547dbd7"],
];
const vaultAddress = "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsq26fc4qv3v7ql6895wjt37jg9s7rzh8k8gwg8c5e";
const vaultHash = "0xb490e89c0621dd784159f1978a0533477dbbd03439557728f1053df1f5230574";
const secpDataHash = "0xf66ca3517241864672b7f47d093aec4d6d4d07824068993eacd728eb9078e236";
const client = new ccc.ClientPublicTestnet({url:"https://testnet.ckb.dev/", fallbacks:[]});
const parse = raw => ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(raw));
const lockOf = ({code_hash, hash_type, args}) => ccc.Script.from({codeHash:code_hash, hashType:hash_type, args});
const readCell = ({txHash, index}) => rpc("get_live_cell", [{tx_hash:txHash, index:ccc.numToHex(BigInt(index))}, true, true]);
const {script:custody} = await ccc.Address.fromString(vaultAddress, client);
assert.equal(custody.hash(), vaultHash);
const [mode, ...args] = process.argv.slice(2);

async function prepare(manifestFile, draftFile, build, outputFile) {
  const manifest = parseExchangeManifest(JSON.parse(readFileSync(manifestFile, "utf8")), "pudge");
  const draft = JSON.parse(readFileSync(draftFile, "utf8"));
  const funder = draft.funding.deployer.address;
  const {script:owner} = await ccc.Address.fromString(funder, client);
  assert.equal(owner.hash(), PUDGE_GATE2_OWNER);
  const definitions = books.map(([name, file, expectedDataHash]) => {
    assert.notEqual(manifest.codes[name].dataHash, expectedDataHash, "This manifest already uses the correction");
    return {name, data:ccc.hexFrom(readFileSync(join(build, file))), expectedDataHash};
  });
  const [pool, consensus] = await Promise.all([rpc("tx_pool_info"), rpc("get_consensus"), verifyExchangeManifest(rpc, manifest)]);
  // Keep the historical anchor and every older publication out of funding.
  const kept = new Set([exchangePointKey(PUDGE_GATE2_ANCHOR)]), publications = new Set(Object.values(PUDGE_GATE2_STAGE_TXS));
  const candidates = [];
  for await (const cell of discoverExchangeFunding(rpc, {genesis:manifest.genesis, owner, blocked:kept, protectedCodes:manifest.codes})) {
    if (!cell.type && !publications.has(cell.outPoint.txHash)) candidates.push(cell);
  }
  candidates.sort((a,b) => a.capacity < b.capacity ? 1 : -1);
  const secp = {...manifest.wallets.secp, depType:"depGroup"};
  const result = prepareCodeDeployment(definitions, candidates, owner, secp, BigInt(pool.min_fee_rate), [...kept], custody);
  assert.equal(result.status, "review", "The funding wallet does not hold enough free CKB");
  assert(result.size + 4n <= BigInt(pool.tx_size_limit ?? consensus.max_block_bytes) && result.size + 4n <= BigInt(consensus.max_block_bytes));
  const review = {status:"unsigned-owner-review", genesis:manifest.genesis, funder, custodyAddress:vaultAddress, hash:result.hash,
    codeCapacity:result.outputCapacity, fee:result.fee, change:result.change, size:result.size, selected:result.selected, contractsLabel:"Corrected contracts",
    codeCells:books.map(([name,, dataHash], i) => ({name, family:"Corrected", dataHash, outPoint:manifest.codes[name].outPoint, outputIndex:ccc.numToHex(i)})),
    transaction:cccA.JsonRpcTransformers.transactionFrom(result.transaction)};
  const text = JSON.stringify(review, (_, value) => typeof value === "bigint" ? value.toString() : value, 2);
  writeFileSync(outputFile, text + "\n", {flag:"wx"});
  const {transaction, ...shown} = JSON.parse(text);
  console.log(JSON.stringify({...shown, funder:"…" + funder.slice(-5), custodyAddress:"…" + vaultAddress.slice(-5)}, null, 1));
}

async function serve(filename, pinnedHash, dir) {
  const review = JSON.parse(readFileSync(filename, "utf8")), tx = parse(review.transaction), hash = tx.hash();
  const {script:owner} = await ccc.Address.fromString(review.funder, client);
  assert(review.status === "unsigned-owner-review" && pinnedHash === hash && review.hash === hash);
  assert.equal(review.genesis, PUDGE_GATE2_GENESIS);
  assert.equal(owner.hash(), PUDGE_GATE2_OWNER);
  assert.equal(review.custodyAddress, vaultAddress);
  assert(tx.inputs.length === review.selected.length && tx.inputs.every((input,i) => input.previousOutput.eq(review.selected[i].outPoint) && input.since === 0n));
  assert(tx.outputs.length === books.length + 1 && tx.outputs.every(output => !output.type));
  books.forEach(([name,, dataHash], i) => {
    assert(tx.outputs[i].lock.eq(custody) && review.codeCells[i].name === name && review.codeCells[i].dataHash === dataHash);
    assert.equal(ccc.hashCkb(tx.outputsData[i]), dataHash);
  });
  const change = tx.outputs.at(-1), paid = review.selected.reduce((sum, input) => sum + BigInt(input.capacity), 0n);
  assert(change.lock.eq(owner) && tx.outputsData.at(-1) === "0x" && change.capacity === BigInt(review.change));
  assert.equal(paid - tx.getOutputsCapacity(), BigInt(review.fee));
  assert.equal(tx.getOutputsCapacity() - change.capacity, BigInt(review.codeCapacity));
  const secp = await client.getKnownScript(ccc.KnownScript.Secp256k1Blake160), [secpDep] = await client.getCellDeps(secp.cellDeps);
  assert(tx.cellDeps.length === 1 && tx.cellDeps[0].eq(secpDep));

  async function fresh() {
    const [genesis, pool, pending, dependency] = await Promise.all([rpc("get_block_hash", ["0x0"]), rpc("tx_pool_info"),
      pendingExchangeSpends(rpc), readCell(secpDep.outPoint)]);
    assert.equal(genesis, PUDGE_GATE2_GENESIS);
    assert(dependency.status === "live" && ccc.hashCkb(dependency.cell.data.content) === secpDataHash);
    assert(tx.estimateFee(BigInt(pool.min_fee_rate)) <= BigInt(review.fee), "Pudge minimum fee changed");
    await Promise.all(review.selected.map(async input => {
      const live = await readCell(input.outPoint);
      assert(live.status === "live" && !pending.has(exchangePointKey(input.outPoint)), "The reviewed funds were used elsewhere. Prepare a new review.");
      assert(owner.eq(lockOf(live.cell.output.lock)) && !live.cell.output.type && live.cell.data.content === "0x");
      assert.equal(BigInt(live.cell.output.capacity), BigInt(input.capacity));
    }));
  }
  const attempt = join(dir, "attempt.json"), receiptFile = join(dir, "confirmed.json");
  async function reconcile() {
    const status = (await rpc("get_transaction", [hash, "0x1"]))?.tx_status;
    if (status?.status !== "committed") return "Signature saved. Waiting for Pudge to confirm.";
    assert.equal(await rpc("get_block_hash", [status.block_number]), status.block_hash);
    const cells = await Promise.all(books.map(async ([name,, dataHash], i) => {
      const outPoint = {txHash:hash, index:ccc.numToHex(i)}, live = await readCell(outPoint);
      assert(live.status === "live" && custody.eq(lockOf(live.cell.output.lock)) && !live.cell.output.type);
      assert.equal(ccc.hashCkb(live.cell.data.content), dataHash);
      return {name, dataHash, outPoint};
    }));
    if (!existsSync(receiptFile)) writeFileSync(receiptFile, JSON.stringify({genesis:review.genesis, hash,
      blockNumber:status.block_number, blockHash:status.block_hash, cells}, null, 2) + "\n", {flag:"wx"});
    return "All four corrected contracts are confirmed on Pudge.";
  }
  await fresh();
  const host = "127.0.0.1:3169", origin = "http://" + host;
  const assets = new Map([["/", ["text/html; charset=utf-8", "index.html"]], ["/signer.js", ["text/javascript; charset=utf-8", "signer.js"]]]
    .map(([path, [type, file]]) => [path, {type, bin:readFileSync(join(dir, file))}]));
  const json = (res, status, value) => res.writeHead(status, {"Content-Type":"application/json"}).end(JSON.stringify(value));
  createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
    if (req.headers.host !== host) return json(res, 400, {error:"Use the local signing URL"});
    try {
      const asset = req.method === "GET" && assets.get(req.url);
      if (asset) return res.writeHead(200, {"Content-Type":asset.type}).end(asset.bin);
      if (req.method === "GET" && req.url === "/review") {
        const attempted = existsSync(attempt), message = attempted ? await reconcile() : undefined;
        if (!attempted) await fresh();
        return json(res, 200, {...review, attempted, message});
      }
      if (req.method === "POST" && req.url === "/submit" && req.headers.origin === origin) {
        assert(!existsSync(attempt), "An approval is already recorded. Check its receipt first.");
        let body = "";
        for await (const chunk of req) { body += chunk; assert(body.length <= 2 * Number(review.size) + 64_000, "Unexpected wallet response size"); }
        const signed = parse(JSON.parse(body));
        verifyInitializationSignature(tx, signed, tx.inputs.map(() => ({lock:owner})), 0, owner.hash());
        await fresh();
        const raw = cccA.JsonRpcTransformers.transactionFrom(signed), {cycles} = await rpc("estimate_cycles", [raw]);
        assert(BigInt(cycles) > 0n);
        writeFileSync(attempt, JSON.stringify({hash, transaction:raw, cycles, at:new Date().toISOString()}, null, 2) + "\n", {flag:"wx"});
        assert.equal(await rpc("send_transaction", [raw, "passthrough"]), hash);
        return json(res, 200, {hash});
      }
      return json(res, 404, {error:"Endpoint unavailable"});
    } catch (error) { return json(res, 409, {error:error.message}); }
  }).listen(3169, "127.0.0.1", () => console.log("Signing page ready " + origin + " " + hash));
}
async function stage(manifestFile, receiptFile, outputFile) {
  const manifest = JSON.parse(readFileSync(manifestFile, "utf8")), receipt = JSON.parse(readFileSync(receiptFile, "utf8"));
  assert.equal(receipt.genesis, manifest.genesis);
  assert.equal(await rpc("get_block_hash", [receipt.blockNumber]), receipt.blockHash);
  for (const [name,, dataHash] of books) {
    const cell = receipt.cells.find(cell => cell.name === name);
    assert(cell.dataHash === dataHash && cell.outPoint.txHash === receipt.hash);
    Object.assign(manifest.codes[name], {codeHash:dataHash, dataHash, outPoint:cell.outPoint});
  }
  const next = parseExchangeManifest(manifest, "pudge");
  await verifyExchangeManifest(rpc, next);
  writeFileSync(outputFile, JSON.stringify(next, null, 2) + "\n", {flag:"wx"});
  console.log("Manifest verified against the published contracts.");
}
const run = {prepare:[prepare,4], serve:[serve,3], stage:[stage,3]}[mode];
assert(run && args.length === run[1], "Choose prepare, serve or stage with its arguments");
await run[0](...args);
