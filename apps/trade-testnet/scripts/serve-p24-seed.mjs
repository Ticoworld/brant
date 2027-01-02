import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ccc } from "@ckb-ccc/core";
import { cccA } from "@ckb-ccc/core/advanced";
import { canonicalFundedTransaction } from "../lib/v2-engine/funded-order-recovery.ts";
import { parseExchangeManifest, verifyExchangeManifest } from "../lib/v2-engine/exchange-manifest.ts";
import { discoverExchangeFunding, exchangeWalletTerms, fundExchangeReview } from "../lib/v2-engine/exchange-funding.ts";
import { exchangeReviewJournal } from "../lib/v2-engine/exchange-review-journal.ts";
import { prepareExchangeOperation } from "../lib/v2-engine/exchange-operations.ts";
import { exchangeToken } from "../lib/v2-engine/exchange-sweep.ts";
import { assembleFundedTransaction, fundedOccupiedCapacity } from "../lib/v2-engine/funded-orders.ts";
import { verifyInitializationSignature } from "../lib/v2-engine/initialization-signature.ts";

const [dir, manifestFile] = process.argv.slice(2);
assert(dir && manifestFile, "Supply the local signer directory and verified manifest");
const host = "127.0.0.1:3167";
const origin = "http://" + host;
const endpoint = "https://testnet.ckb.dev/";
const address = "ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqfkauuw6p3sp7s0x4l37dst397ywmzuf7gzldwps";
const publication = "0x3554dbee576113943caa0cb0938cf3b2bcedb973112c60dc068a117660364dcb";
const { script: owner } = await ccc.Address.fromString(address, new ccc.ClientPublicTestnet({ url: endpoint }));
const toRaw = cccA.JsonRpcTransformers.transactionFrom;
const parse = raw => ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(raw));
const encode = value => JSON.stringify(value, (_, item) => typeof item === "bigint" ? item.toString() : item);
const rpc = async (method, params = []) => {
  for (let attempt = 0; attempt < (method === "send_transaction" ? 1 : 3); attempt++) {
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(12000) });
      const { result, error } = await response.json();
      if (!response.ok || error) throw Error(error?.message ?? response.statusText);
      return result;
    } catch (error) {
      if (method === "send_transaction" || attempt === 2) throw Error(method + ": " + error.message);
    }
  }
};
const manifest = parseExchangeManifest(JSON.parse(readFileSync(manifestFile, "utf8")), "pudge");
assert.equal(manifest.feePolicy.platform, owner.hash());
assert(Object.values(manifest.codes).every(code => code.outPoint.txHash === publication));
await verifyExchangeManifest(rpc, manifest);
const db = new DatabaseSync(join(dir, "seed.sqlite"));
db.exec("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS seed (step INTEGER PRIMARY KEY, review TEXT NOT NULL)");
const journal = exchangeReviewJournal(db, rpc, manifest.genesis);
const unit = 100_000_000n;
const labels = [
  ["Platform fee collectors", "Register the Brant fee wallet and fund two refundable collector shards."],
  ["Orchard fractional market (ORCH)", "Launch 1,000,000 ORCH with eight decimals and a 10,000 CKB full curve reserve (0.01 CKB per ORCH, before fees)."],
  ["Plain xUDT issuance (BPT)", "Issue 100,000 Brant Preview Token to the connected wallet. That wallet retains mint authority."],
  ["BPT Maker Vault", "Fund three BPT asks (250, 500 and 1,000 BPT) and one 250 BPT bid."],
];
const plainPin = manifest.tokens.find(token => token.hashType === "type" && token.dataHash === "0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95");
assert(plainPin);
const type = ccc.Script.from({ codeHash: plainPin.codeHash, hashType: plainPin.hashType, args: owner.hash() });
const blocked = () => ({ owner, walletBlocked: journal.walletPoints(owner.hash()), collectorBlocked: journal.busyShards() });

async function issue() {
  const { deps, witnessBytes } = exchangeWalletTerms(manifest, owner);
  const [pool, consensus] = await Promise.all([rpc("tx_pool_info"), rpc("get_consensus")]);
  const feeRate = BigInt(pool.min_fee_rate), maxBlock = BigInt(consensus.max_block_bytes);
  const maxPool = BigInt(pool.tx_size_limit ?? maxBlock);
  const data = ccc.hexFrom(ccc.numLeToBytes(100_000n * unit, 16));
  const deposited = fundedOccupiedCapacity(owner, type, data);
  const review = await fundExchangeReview(discoverExchangeFunding(rpc, { genesis: manifest.genesis, owner, blocked: blocked().walletBlocked,protectedCodes:manifest.codes }), {
    owner, feeRate, witnessBytes, deps: [...deps, exchangeToken(manifest, type).dep], maxBytes: maxPool < maxBlock ? maxPool : maxBlock,
    build: funding => assembleFundedTransaction(funding, [], [{ lock: owner, type, data, capacity: deposited }], []),
  });
  return { review, feeRate, deposited };
}

async function prepare(step) {
  const prepareOp = operation => prepareExchangeOperation(rpc, manifest, operation, blocked());
  const current = step === 0 ? await prepareOp({ action: "register", shards: 2 })
    : step === 1 ? await prepareOp({ action: "launch", supply: 1_000_000n * unit, raise: 10_000n * unit, collectorFees: true })
    : step === 2 ? await issue()
    : await prepareOp({ action: "post", book: "vaultFee", type, levels: [
      { side: "ask", quantity: 250n * unit, quote: 250_000_000n },
      { side: "ask", quantity: 500n * unit, quote: 600_000_000n },
      { side: "ask", quantity: 1000n * unit, quote: 1500_000_000n },
      { side: "bid", quantity: 250n * unit, quote: 200_000_000n },
    ] });
  const { review, feeRate, deposited } = current;
  assert.equal(review.walletIndex, 0);
  const booked = journal.reserve(review, owner, feeRate);
  const last = review.tx.outputs.at(-1);
  assert(last?.lock.eq(owner)&&!last.type);
  const result = { step, id: booked.id, hash: booked.txHash, label: labels[step][0], details: labels[step][1],
    funder: address, beneficiary: address, fee: booked.fee, transaction: booked.transaction,
    codeCapacity: deposited, change: last.capacity, selected: review.inputs };
  db.prepare("INSERT OR REPLACE INTO seed VALUES (?,?)").run(step, encode(result));
  return result;
}

async function liveInputs(review) {
  assert.equal(await rpc("get_block_hash", ["0x0"]), manifest.genesis);
  for (const input of review.selected) {
    const point = { tx_hash: input.outPoint.txHash, index: ccc.numToHex(BigInt(input.outPoint.index)) };
    const live = await rpc("get_live_cell", [point, true, true]);
    assert.equal(live?.status, "live", "A funding cell is no longer live");
    const script = raw => ccc.Script.from({ args: raw.args, codeHash: raw.code_hash, hashType: raw.hash_type });
    assert(script(live.cell.output.lock).eq(owner));
    const liveType = live.cell.output.type;
    assert(input.type ? liveType && script(liveType).eq(input.type) : !liveType);
    assert.equal(live.cell.data.content, input.data);
    assert.equal(BigInt(live.cell.output.capacity), BigInt(input.capacity));
  }
}

async function next() {
  for (let step = 0; step < labels.length; step++) {
    const saved = db.prepare("SELECT review FROM seed WHERE step=?").get(step);
    if (!saved) return prepare(step);
    const review = JSON.parse(saved.review);
    const status = await journal.status(review.id);
    if (status.state === "confirmed") {
      await canonicalFundedTransaction(rpc, review.hash);
      continue;
    }
    if (status.state === "reviewed") { await liveInputs(review); return review; }
    if (status.state === "expired" || status.state === "released" || status.state === "competing-spend") return prepare(step);
    return { ...review, attempted: true, message: status.message };
  }
  const completed = db.prepare("SELECT review FROM seed ORDER BY step").all().map(row => {
    const { hash, label } = JSON.parse(row.review);
    return { hash, label };
  });
  writeFileSync(join(dir, "confirmed-seed.json"), encode(completed) + "\n");
  return { completed };
}

const assets = new Map([["/", ["text/html; charset=utf-8", "index.html"]], ["/signer.js", ["text/javascript; charset=utf-8", "signer.js"]]]
  .map(([route, [contentType, name]]) => [route, { contentType, bytes: readFileSync(join(dir, name)) }]));
let serial = Promise.resolve();
function serialized(work) {
  const next = serial.then(work);
  serial = next.catch(() => {});
  return next;
}
const json = (res, code, body) => res.writeHead(code, { "content-type": "application/json" }).end(encode(body));
createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
  if (req.headers.host !== host) return json(res, 400, { error: "Use the exact local signing address" });
  try {
    const asset = req.method === "GET" && assets.get(req.url);
    if (asset) return res.writeHead(200, { "content-type": asset.contentType }).end(asset.bytes);
    if (req.method === "GET" && req.url === "/review") {
      const review = await serialized(next);
      if (review.completed) return json(res, 410, { error: "All four Pudge setup transactions are confirmed.", confirmed: review.completed });
      return json(res, 200, review);
    }
    if (req.method === "POST" && req.url === "/submit" && req.headers.origin === origin) {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        assert(size <= 1_000_000, "Wallet response exceeds the expected size");
        chunks.push(chunk);
      }
      const signed = parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      const result = await serialized(async () => {
        const review = await next();
        assert(!review.attempted && !review.completed && review.hash === signed.hash(), "The signed transaction is no longer the active review");
        verifyInitializationSignature(parse(review.transaction), signed, review.selected, 0, owner.hash());
        const status = await journal.submit(review.id, toRaw(signed));
        return { hash: review.hash, message: status.message };
      });
      return json(res, 200, result);
    }
    return json(res, 404, { error: "Endpoint unavailable" });
  } catch (error) {
    return json(res, 409, { error: error.message });
  }
}).listen(3167, "127.0.0.1", () => console.log(origin));
