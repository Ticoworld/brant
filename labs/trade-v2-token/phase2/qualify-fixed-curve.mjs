import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { encodeFixedCurveTerms, fixedCurveReserve } from "../../../apps/trade-testnet/lib/v2-engine/fixed-curve.ts";
import { decodeFixedCustodyLeaf, decodeFixedCustodyState, encodeFixedCustodyLeaf, encodeFixedCustodyState } from "../../../apps/trade-testnet/lib/v2-engine/fixed-custody.ts";
import { qualifyMarket } from "./qualify-market.mjs";

const require = createRequire(import.meta.url);
const native = require("../../rebuild/native/src/lib.cjs");
const signGroup = require("../../rebuild/native/node_modules/@nervosnetwork/ckb-sdk-core/lib/signWitnessGroup.js").default;
const [probePath, smtTool, ckb = join(native.ROOT, "tools/ckb")] = process.argv.slice(2).map(p => resolve(p));
if (!probePath) throw Error("Pass the compiled fixed curve probe and optionally the Phase 2 SMT tool");
const probeBinary = readFileSync(probePath);
const probeHash = native.hash(probeBinary);
const marketBuildDir = process.env.BRANT_PHASE2_MARKET_BUILD;
const fundedOrderPath = process.env.BRANT_PHASE22_ORDER_BINARY;
const joyArchive = process.env.BRANT_ISOLATED_JOYID_ARCHIVE;
if (marketBuildDir && !smtTool) throw Error("The market qualification requires the Phase 2 SMT tool");
const evidenceRoot = process.env.BRANT_PHASE2_EVIDENCE_ROOT ?? tmpdir();
mkdirSync(evidenceRoot, { recursive: true, mode: 0o700 });
const evidence = mkdtempSync(join(evidenceRoot, "brant-phase2-curve-"));
const chain = join(evidence, "chain");

async function reserveLocalPort() {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server;
}

const [rpcPort, p2pPort] = await Promise.all([reserveLocalPort(), reserveLocalPort()]);
const rpcAddress = `http://127.0.0.1:${rpcPort.address().port}`;
execFileSync(process.execPath, [join(native.ROOT, "src/setup.cjs"), chain], {
  env: {
    PATH: process.env.PATH,
    CKB_BIN: ckb,
    TRADE_NATIVE_RPC_PORT: String(rpcPort.address().port),
    TRADE_NATIVE_P2P_PORT: String(p2pPort.address().port),
    ...(joyArchive ? { BRANT_ISOLATED_JOYID_ARCHIVE: joyArchive, BRANT_ISOLATED_JOYID: "1" } : {}),
  },
});
const spec = join(chain, "specs/dev.toml");
const binaries = { fixed_curve_probe: probeBinary };
if (fundedOrderPath) binaries.funded_order = readFileSync(fundedOrderPath);
if (process.env.BRANT_PHASE22_SUDT_BINARY) {
  binaries.sudt = readFileSync(process.env.BRANT_PHASE22_SUDT_BINARY);
  assert.equal(native.hash(binaries.sudt), "0xe1e354d6d643ad42724d40967e334984534e0367405c5ae42a9d7d63d77df419");
}
if (marketBuildDir) {
  for (const name of ["market_lock", "custody_lock", "market_initializer"]) binaries[name] = readFileSync(join(marketBuildDir, name));
  if (process.env.BRANT_TEST_OMNI_BINARY) {
    binaries.omnilock = readFileSync(process.env.BRANT_TEST_OMNI_BINARY);
    assert.equal(native.hash(binaries.omnilock), "0x6b29b6f10346b43c540e53806ba88ba0fe3a0c3a29d7448ef555840c8f8318fa");
  }
}
let systemCells = "";
for (const [name, binary] of Object.entries(binaries)) {
  writeFileSync(join(chain, name), binary, { flag: "wx" });
  const capacity = BigInt(binary.length + 200) * native.UNIT;
  systemCells += `[[genesis.system_cells]]\nfile = { file = "../${name}" }\ncreate_type_id = false\ncapacity = ${capacity}\n\n`;
}
writeFileSync(spec, readFileSync(spec, "utf8").replace("[genesis.system_cells_lock]", systemCells + "[genesis.system_cells_lock]"));
await Promise.all([rpcPort, p2pPort].map(server => new Promise(resolveClose => server.close(resolveClose))));

function startNode() {
  const log = openSync(join(evidence, "node.log"), "a");
  try {
    return spawn(ckb, ["run", "-C", chain, "--ba-advanced", "--indexer"], { stdio: ["ignore", log, log] });
  } finally {
    closeSync(log);
  }
}

let node = startNode();
async function stopNode() {
  if (node.exitCode === null && node.signalCode === null) {
    const stopped = once(node, "exit");
    node.kill();
    await stopped;
  }
}

let rpcId = 0;
async function rpc(method, params = []) {
  const response = await fetch(rpcAddress, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    signal: AbortSignal.timeout(5_000),
  });
  const { result, error } = await response.json();
  if (error) throw Error(`${method}: ${error.message}`);
  return result;
}

async function readGenesis() {
  for (let attempt = 0; attempt < 100; attempt++) {
    assert.equal(node.exitCode, null, `CKB shut down, see ${evidence}/node.log`);
    const genesis = await rpc("get_block_by_number", ["0x0"]).catch(() => undefined);
    if (genesis) return genesis;
    await delay(100);
  }
  throw Error("Isolated CKB startup timed out");
}

async function indexerReady() {
  for (let attempt = 0; attempt < 100; attempt++) {
    const [indexed, tip] = await Promise.all([rpc("get_indexer_tip"), rpc("get_tip_header")]);
    if (indexed?.block_hash === tip.hash) return;
    await delay(100);
  }
  throw Error("Isolated indexer did not catch up");
}

const { b, fee, hash, hex, hx, le, locks, keys, snake, U, UNIT } = native;
const point = (txHash, index) => ({ txHash, index: hex(index) });
const fund = (outPoint, capacity) => ({ outPoint, capacity });
const output = (capacity, lock) => ({ capacity: hex(capacity), lock });
function transaction(input, deps, outputs, witness = "0x") {
  return {
    version: "0x0", cellDeps: deps, headerDeps: [],
    inputs: [{ previousOutput: input.outPoint, since: "0x0" }],
    outputs, outputsData: outputs.map(() => "0x"), witnesses: [witness],
  };
}

async function commit(transactionToCommit) {
  const raw = snake(transactionToCommit);
  const cycles = await rpc("estimate_cycles", [raw]);
  const txHash = await rpc("send_transaction", [raw, "passthrough"]);
  for (let attempt = 0; attempt < 50; attempt++) {
    const receipt = await rpc("get_transaction", [txHash]);
    if (receipt?.tx_status.status === "committed") {
      assert.equal(await rpc("get_block_hash", [receipt.tx_status.block_number]), receipt.tx_status.block_hash);
      return { txHash, cycles: cycles.cycles, receipt };
    }
    await rpc("generate_block");
  }
  throw Error(`Transaction did not commit: ${txHash}`);
}

async function settleCompetingTrades(first, second) {
  const transactions = [first, second];
  const hashes = transactions.map(transaction => U.rawTransactionToHash(transaction));
  await Promise.all(transactions.map(transaction => rpc("estimate_cycles", [snake(transaction)])));
  const attempts = await Promise.allSettled(transactions.map(transaction => rpc("send_transaction", [snake(transaction), "passthrough"])));
  assert(attempts.some(attempt => attempt.status === "fulfilled"), "Both competing trades were refused");
  for (let attempt = 0; attempt < 50; attempt++) {
    const receipts = await Promise.all(hashes.map(hashValue => rpc("get_transaction", [hashValue])));
    const committed = receipts.flatMap((record, index) => record?.tx_status.status === "committed" ? [{ index, record }] : []);
    if (committed.length) {
      assert.equal(committed.length, 1);
      const [{ index, record }] = committed;
      assert.equal(await rpc("get_block_hash", [record.tx_status.block_number]), record.tx_status.block_hash);
      return { winner: index, hashes, receipts,
        accepted: attempts.map(result => result.status === "fulfilled") };
    }
    await rpc("generate_block");
  }
  throw Error("Competing trades did not reach canonical settlement");
}

function custodyProofs(genesisHash) {
  const domain = {
    market_script_hash: U.scriptToHash(locks[0]),
    xudt_type_script_hash: U.scriptToHash(locks[1]),
    genesis_hash: genesisHash,
    custody_marker_type_hash: U.scriptToHash(locks[2]),
  };
  const owner = (index, balance, revision) => ({
    owner_lock_hash: U.scriptToHash(locks[index]),
    balance: balance.toString(), revision: revision.toString(), active: balance > 0n,
  });
  const supply = (1n << 128n) - 1n;
  const amount = (1n << 99n) + 123_456_789n;
  const initial = owner(0, supply, 0n);
  const remaining = owner(0, supply - amount, 1n);
  const received = owner(1, amount, 1n);
  const requests = [
    { op: 0, owners: [], updates: [initial] },
    { op: 3, owners: [initial], updates: [remaining, received] },
    { op: 5, owners: [remaining, received], updates: [owner(1, 0n, 2n)] },
  ];
  let priorRoot = `0x${"00".repeat(32)}`;
  return requests.map(request => {
    const report = JSON.parse(execFileSync(smtTool, ["proof-phase2", "-"], {
      input: JSON.stringify({ domain, ...request }),
    }));
    assert.equal(report.old_root, priorRoot);
    priorRoot = report.new_root;
    const before = encodeFixedCustodyState(BigInt(report.total_before), b(report.old_root));
    const after = encodeFixedCustodyState(BigInt(report.total_after), b(report.new_root));
    assert.equal(decodeFixedCustodyState(after).amount, request.op === 5 ? supply - amount : supply);
    for (const update of report.updates) {
      const { balance, revision, status } = decodeFixedCustodyLeaf(b(update.new_value));
      assert.equal(balance.toString(), update.new.balance);
      assert.equal(revision.toString(), update.new.revision);
      assert.equal(status, update.new.active ? 1 : 2);
      assert.equal(hx(Buffer.from(encodeFixedCustodyLeaf({ balance, revision, status }))), update.new_value);
    }
    const witness = hx(Buffer.concat([
      Buffer.from([2]), ...Object.values(domain).map(b), before, after, b(report.contract_witness.hex),
    ]));
    return { report, witness };
  });
}

try {
  const genesis = await readGenesis();
  const genesisCellbase = genesis.transactions[0];
  const probeIndex = genesisCellbase.outputs_data.findIndex(data => hash(b(data)) === probeHash);
  assert(probeIndex >= 0, "Unexpected isolated genesis probe dependency");
  const fundingIndex = genesisCellbase.outputs.findIndex(({ lock }) =>
    lock.code_hash === locks[0].codeHash && lock.hash_type === locks[0].hashType && lock.args === locks[0].args);
  assert(fundingIndex >= 0, "Disposable secp funding cell unavailable");
  const initial = fund(point(genesisCellbase.hash, fundingIndex), BigInt(genesisCellbase.outputs[fundingIndex].capacity));
  const secp = { outPoint: point(genesis.transactions[1].hash, 0), depType: "depGroup" };
  const probeDep = { outPoint: point(genesisCellbase.hash, probeIndex), depType: "code" };
  const probeLock = { codeHash: probeHash, hashType: "data1", args: "0x" };
  for (let i = 0; i < 12; i++) await rpc("generate_block");
  const probeCapacity = 100n * UNIT;
  const custodyCases = smtTool ? custodyProofs(genesis.header.hash) : [];
  const probeOutputs = Array.from({ length: 1 + custodyCases.length }, () => output(probeCapacity, probeLock));
  const create = transaction(initial, [secp], [
    ...probeOutputs,
    output(initial.capacity - probeCapacity * BigInt(probeOutputs.length) - fee, locks[0]),
  ]);
  create.witnesses = signGroup(keys[0], U.rawTransactionToHash(create), [{ lock: "", inputType: "", outputType: "" }]);
  const created = await commit(create);

  const maxAmount = (1n << 128n) - 1n;
  const maxCapacity = (1n << 64n) - 1n;
  const markets = [
    { supply: 10n ** 27n, capacityFloor: 300n * UNIT, linearReserve: 100_000n * UNIT, quadraticReserve: 900_000n * UNIT },
    { supply: maxAmount, capacityFloor: 1n, linearReserve: maxCapacity / 2n, quadraticReserve: maxCapacity / 2n },
    { supply: maxAmount - 35n, capacityFloor: 1n, linearReserve: 0n, quadraticReserve: maxCapacity - 1n },
    { supply: (1n << 96n) - 31n, capacityFloor: 1n, linearReserve: 7_542_324_567_234_345_678n, quadraticReserve: 0n },
  ];
  const vectors = markets.flatMap(terms => {
    const { supply } = terms;
    const samples = [0n, 1n, supply / 29n, (supply * 5n) / 11n + 76n, supply / 2n, supply - 2n, supply - 1n, supply];
    return samples.map(sold => ({ terms, sold, expected: fixedCurveReserve(terms, sold) }));
  });
  const witness = hx(Buffer.concat(vectors.map(({ terms, sold, expected }) =>
    Buffer.concat([encodeFixedCurveTerms(terms), le(sold, 16), le(expected)]))));
  const consume = transaction(fund(point(created.txHash, 0), probeCapacity), [probeDep], [output(probeCapacity - fee, locks[0])], witness);
  const committed = await commit(consume);
  const custody = [];
  for (const [index, sample] of custodyCases.entries()) {
    const input = fund(point(created.txHash, index + 1), probeCapacity);
    const consumeCustody = transaction(input, [probeDep], [output(probeCapacity - fee, locks[0])], sample.witness);
    const checked = await commit(consumeCustody);
    custody.push({ checked, report: sample.report });
    console.log(`Custody proof for operation ${sample.report.operation} committed: ${checked.txHash} (${BigInt(checked.cycles)} cycles)`);
  }
  let market;
  if (marketBuildDir) {
    const lookupCode = bytes => {
      const codeHash = hash(bytes);
      const index = genesisCellbase.outputs_data.findIndex(data => hash(b(data)) === codeHash);
      assert(index >= 0, `Missing isolated code cell ${codeHash}`);
      return {
        script: { codeHash, hashType: "data1", args: "0x" },
        dep: { outPoint: point(genesisCellbase.hash, index), depType: "code" },
      };
    };
    market = await qualifyMarket({
      mintFunding: fund(point(created.txHash, probeOutputs.length), initial.capacity - probeCapacity * BigInt(probeOutputs.length) - fee),
      secp, genesisHash: genesis.header.hash, commit, rpc, smtTool, indexerReady, rpcAddress, settleCompetingTrades,
      reservationPath: join(evidence, "funding.sqlite"), qualifyJoyId: Boolean(joyArchive),
      restart: async () => {
        await stopNode();
        node = startNode();
        assert.equal((await readGenesis()).header.hash, genesis.header.hash);
        await indexerReady();
      },
      chainCodes: {
        market: lookupCode(binaries.market_lock),
        custody: lookupCode(binaries.custody_lock),
        initializer: lookupCode(binaries.market_initializer),
        xudt: lookupCode(readFileSync(join(native.ROOT, "vendor/ickb/build/release/xudt"))),
        ...(binaries.omnilock ? { omni: lookupCode(binaries.omnilock) } : {}),
        ...(binaries.funded_order ? { fundedOrder: lookupCode(binaries.funded_order) } : {}),
        ...(binaries.sudt ? { sudt: lookupCode(binaries.sudt) } : {}),
      },
      ...(binaries.funded_order ? { orderFunding: (() => {
        const index = genesisCellbase.outputs.findIndex(({ lock }) => lock.args === locks[1].args &&
          lock.code_hash === locks[1].codeHash && lock.hash_type === locks[1].hashType);
        assert(index >= 0, "Independent order funding unavailable");
        return { outPoint: point(genesisCellbase.hash, index), capacity: BigInt(genesisCellbase.outputs[index].capacity),
          lock: locks[1], data: "0x" };
      })() } : {}),
    });
    for (const stage of ["minted", "bought", "sold", "withdrawn"]) {
      console.log(`Phase 2 native ${stage}: ${market[stage].txHash} (${BigInt(market[stage].cycles)} cycles)`);
    }
    if (market.walletClaim) console.log(`Phase 2 fee claims: ${market.claim.txHash}, ${market.walletClaim.txHash}`);
    if (market.race) console.log(`Mixed-profile winner: ${market.race.hashes[market.race.winner]}; refreshed fill: ${market.race.retry.txHash}`);
    if (market.joy) console.log(`JoyID fixture Buy using ${market.joy.fundedCells} cells: ${market.joy.bought.txHash}; Sell: ${market.joy.sold.txHash}; withdrawal: ${market.joy.withdrawn.txHash}`);
  }
  const result = { genesis: genesis.header.hash, probeHash, created, committed, vectors, custody, market };
  native.write(join(evidence, "qualification.json"), result);
  console.log(`${vectors.length} reserve vectors committed on isolated CKB: ${committed.txHash} (${BigInt(committed.cycles)} cycles)`);
} finally {
  console.log(`Evidence: ${evidence}`);
  await stopNode();
}
