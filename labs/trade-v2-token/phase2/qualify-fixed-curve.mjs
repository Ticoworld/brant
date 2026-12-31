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
import { qualifyMakerVault } from "./qualify-maker-vault.mjs";
import { qualifyFeeCollectors } from "./qualify-fee-collectors.mjs";
import { createJoyIdFixture } from "./joyid-fixture.mjs";
import { verifyJoyIdDependencies } from "../../../apps/trade-testnet/scripts/verify-p13c-joyid-dependencies.mjs";
import { parseExchangeManifest, verifyExchangeManifest } from "../../../apps/trade-testnet/lib/v2-engine/exchange-manifest.ts";
import { qualifyExchangeProduct } from "./qualify-exchange-product.mjs";
import { settlementFeeDelta } from "../../../apps/trade-testnet/lib/v2-engine/settlement-fee-math.ts";

const require = createRequire(import.meta.url);
const native = require("../../rebuild/native/src/lib.cjs");
const signGroup = require("../../rebuild/native/node_modules/@nervosnetwork/ckb-sdk-core/lib/signWitnessGroup.js").default;
const [probePath, smtTool, ckb = join(native.ROOT, "tools/ckb")] = process.argv.slice(2).map(p => resolve(p));
if (!probePath) throw Error("Pass the compiled fixed curve probe and optionally the Phase 2 SMT tool");
const probeBinary = readFileSync(probePath);
const probeHash = native.hash(probeBinary);
const marketBuildDir = process.env.BRANT_PHASE2_MARKET_BUILD;
const fundedOrderPath = process.env.BRANT_PHASE22_ORDER_BINARY;
const makerVaultPath = process.env.BRANT_PHASE22_VAULT_BINARY;
const baselineOrderPath = process.env.BRANT_PHASE22_BASELINE_BINARY;
const communityPath = process.env.BRANT_PHASE22_COMMUNITY_BINARY;
const collectorBuild = process.env.BRANT_PHASE22_COLLECTOR_BUILD;
const feeLaunchBuild = process.env.BRANT_PHASE22_FEE_LAUNCH_BUILD;
const joyArchive = process.env.BRANT_ISOLATED_JOYID_ARCHIVE;
const joyFeeGate = process.env.BRANT_PHASE23_JOY_GATE === "1";
const exchangeGate = process.env.BRANT_PHASE23_EXCHANGE_GATE === "1";
const productGate = process.env.BRANT_PHASE23_PRODUCT_GATE === "1";
const browserGate = process.env.BRANT_PHASE23_BROWSER_GATE === "1";
if (joyFeeGate && (!joyArchive || !collectorBuild || !feeLaunchBuild || !communityPath || !smtTool)) {
  throw Error("The JoyID fee gate requires the pinned JoyID archive, collectors, fee launch, community and SMT artifacts");
}
if (exchangeGate && (!joyFeeGate || !marketBuildDir || !process.env.BRANT_PHASE22_SUDT_BINARY || !process.env.BRANT_TEST_OMNI_BINARY)) {
  throw Error("The exchange gate also requires fee-free launch artifacts and canonical sUDT and OmniLock binaries");
}
if ((productGate || browserGate) && !exchangeGate) throw Error("Product qualification requires the exchange manifest and native gate");
if (productGate && browserGate) throw Error("Use separate isolated nodes for the product and browser qualification");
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
if (makerVaultPath) binaries.maker_vault = readFileSync(makerVaultPath);
if (baselineOrderPath) binaries.baseline_order = readFileSync(baselineOrderPath);
if (communityPath) binaries.community_registration = readFileSync(communityPath);
if (collectorBuild) {
  if (!communityPath) throw Error("Collector qualification requires the matching community registration executable");
  for (const name of ["fee_collector", "funded_order_fee", "maker_vault_fee"]) binaries[name] = readFileSync(join(collectorBuild, name));
  if (exchangeGate) for (const name of ["funded_order", "maker_vault"]) binaries[name] = readFileSync(join(collectorBuild, name));
}
if (feeLaunchBuild) {
  if (!collectorBuild || !smtTool) throw Error("Fee-enabled launches require collector artifacts and the SMT tool");
  for (const name of ["market_lock", "custody_lock", "market_initializer"]) binaries[`fee_${name}`] = readFileSync(join(feeLaunchBuild, name));
}
if (process.env.BRANT_PHASE22_SUDT_BINARY) {
  binaries.sudt = readFileSync(process.env.BRANT_PHASE22_SUDT_BINARY);
  assert.equal(native.hash(binaries.sudt), "0xe1e354d6d643ad42724d40967e334984534e0367405c5ae42a9d7d63d77df419");
}
if (process.env.BRANT_TEST_OMNI_BINARY) {
  binaries.omnilock = readFileSync(process.env.BRANT_TEST_OMNI_BINARY);
  assert.equal(native.hash(binaries.omnilock), "0x6b29b6f10346b43c540e53806ba88ba0fe3a0c3a29d7448ef555840c8f8318fa");
}
if (marketBuildDir) {
  for (const name of ["market_lock", "custody_lock", "market_initializer"]) binaries[name] = readFileSync(join(marketBuildDir, name));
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
  const feeProbe = process.env.BRANT_PHASE22_FEE_PROBE === "1";
  const probeOutputs = Array.from({ length: 1 + custodyCases.length + Number(feeProbe) + Number(Boolean(communityPath)) },
    () => output(probeCapacity, probeLock));
  const registrationFunding = communityPath ? 800n * UNIT : 0n;
  const marketFunding = initial.capacity - probeCapacity * BigInt(probeOutputs.length) - registrationFunding - fee;
  const create = transaction(initial, [secp], [
    ...probeOutputs, ...(communityPath ? [output(registrationFunding, locks[0])] : []), output(marketFunding, locks[0]),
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
  let fees;
  if (feeProbe) {
    const vectors = [];
    for (const [rate, share, amounts] of [
      [30n, 2000n, [1n, 332n, 1n, 1333n, 2_500_000_325n, 1_250_000_300n]],
      [75n, 3500n, [1n, 133n, 400n, 25_600_130_816n]],
      [0n, 0n, [maxCapacity]], [10_000n, 10_000n, [maxCapacity]],
      [9_999n, 9_999n, [maxCapacity - 1n, 1n]],
    ]) {
      let feeCarry = 0n, communityCarry = 0n, totalFee = 0n, totalCommunity = 0n;
      for (const amount of amounts) {
        const delta = settlementFeeDelta(amount, rate, share, feeCarry, communityCarry);
        assert.equal(delta.platform + delta.community, delta.fee);
        vectors.push({ amount, rate, share, feeCarry, communityCarry, delta });
        ({ feeCarry, communityCarry } = delta);
        totalFee += delta.fee;
        totalCommunity += delta.community;
      }
      const whole = settlementFeeDelta(amounts.reduce((total, amount) => total + amount, 0n), rate, share, 0n, 0n);
      assert.deepEqual([totalFee, totalCommunity, feeCarry, communityCarry],
        [whole.fee, whole.community, whole.feeCarry, whole.communityCarry]);
    }
    const packed = hx(Buffer.concat([Buffer.from([3]), ...vectors.map(({ amount, rate, share, feeCarry, communityCarry, delta }) =>
      Buffer.concat([le(amount), le(rate, 2), le(share, 2), le(feeCarry, 2), le(communityCarry, 2),
        le(delta.platform), le(delta.community), le(delta.feeCarry, 2), le(delta.communityCarry, 2)]))]));
    const spend = transaction(fund(point(created.txHash, 1 + custodyCases.length), probeCapacity), [probeDep],
      [output(probeCapacity - fee, locks[0])], packed);
    const malformed = Buffer.from(b(packed));
    malformed[17] ^= 1;
    await assert.rejects(rpc("estimate_cycles", [snake({ ...spend, witnesses: [hx(malformed)] })]), error => error.message.includes(".html#31"));
    fees = { vectors, checked: await commit(spend) };
    console.log(`Settlement fee vectors committed: ${fees.checked.txHash} (${vectors.length} cases)`);
  }
  let registration, exchangeProductContext;
  if (communityPath) {
    const codeHash = hash(binaries.community_registration);
    const codeIndex = genesisCellbase.outputs_data.findIndex(data => hash(b(data)) === codeHash);
    assert(codeIndex >= 0, "Missing isolated community executable");
    const dependency = { outPoint: point(genesisCellbase.hash, codeIndex), depType: "code" };
    const fundingPoint = point(created.txHash, probeOutputs.length);
    const id = hash(Buffer.concat([b(fundingPoint.txHash), le(fundingPoint.index, 4), le(0)]));
    let joy, joyIdentity;
    if (joyFeeGate) {
      await indexerReady();
      joyIdentity = await verifyJoyIdDependencies(rpc, genesis.header.hash, { localGenesisTypes: true });
      joy = Object.fromEntries(["maker", "taker", "community"].map(role => [role, createJoyIdFixture(rpcAddress, joyIdentity)]));
    }
    const owner = locks[0], recipient = joy ? joy.community.owner.hash() : U.scriptToHash(locks[2]);
    function publish(lock) {
      const type = { codeHash, hashType: "data1", args: U.scriptToHash(lock) + id.slice(2) };
      const tx = transaction(fund(fundingPoint, registrationFunding), [secp, dependency], [
        { lock, type, capacity: hex(190n * UNIT) }, output(registrationFunding - 190n * UNIT - fee, owner),
      ]);
      tx.outputsData[0] = recipient;
      tx.witnesses = signGroup(keys[0], U.rawTransactionToHash(tx), [{ lock: "", inputType: "", outputType: "" }]);
      return tx;
    }
    await assert.rejects(rpc("estimate_cycles", [snake(publish(locks[1]))]), error => error.message.includes(`${codeHash.slice(2)}.html#42`));
    const authorized = await commit(publish(owner));
    const record = { outPoint: point(authorized.txHash, 0), depType: "code" };
    const check = transaction(fund(point(created.txHash, probeOutputs.length - 1), probeCapacity), [probeDep, record],
      [output(probeCapacity - fee, owner)], hx(Buffer.concat([Buffer.from([4]), b(codeHash), b(recipient), le(1, 4)])));
    const wrong = b(check.witnesses[0]);
    wrong[33] ^= 1;
    await assert.rejects(rpc("estimate_cycles", [snake({ ...check, witnesses: [hx(wrong)] })]), error => error.message.includes(".html#32"));
    const verified = await commit(check);
    let collectors, collectorExit;
    if (collectorBuild) {
      const locate = binary => {
        const codeHash = hash(binary);
        const index = genesisCellbase.outputs_data.findIndex(data => hash(b(data)) === codeHash);
        assert(index >= 0, "Missing isolated qualification code");
        return { script: { codeHash, hashType: "data1", args: "0x" },
          dep: { outPoint: point(genesisCellbase.hash, index), depType: "code" } };
      };
      const fundIndex = genesisCellbase.outputs.findIndex(({ lock }) => lock.args === locks[1].args && lock.code_hash === locks[1].codeHash);
      assert(fundIndex >= 0, "Missing collector fixture funding");
      const funding = fund(point(genesisCellbase.hash, fundIndex), BigInt(genesisCellbase.outputs[fundIndex].capacity));
      const xudtBinary = readFileSync(join(native.ROOT, "vendor/ickb/build/release/xudt"));
      let exchange;
      if (exchangeGate) {
        const names = {
          launchMarket: "market_lock", launchCustody: "custody_lock", launchInitializer: "market_initializer",
          collectorMarket: "fee_market_lock", collectorCustody: "fee_custody_lock", collectorInitializer: "fee_market_initializer",
          standalone: "funded_order", standaloneFee: "funded_order_fee", vault: "maker_vault", vaultFee: "maker_vault_fee",
          collector: "fee_collector", community: "community_registration",
        };
        const pin = binary => {
          assert(binary, "Missing exchange manifest executable");
          const { script, dep } = locate(binary);
          return { codeHash: script.codeHash, hashType: script.hashType, dataHash: script.codeHash, outPoint: dep.outPoint };
        };
        const manifest = parseExchangeManifest({
          version: 1, chain: "ckb_dev", genesis: genesis.header.hash,
          codes: Object.fromEntries(Object.entries(names).map(([label, name]) => [label, pin(binaries[name])])),
          tokens: [pin(xudtBinary), pin(binaries.sudt)],
          wallets: {
            secp: { outPoint: secp.outPoint, dataHash: hash(b(genesis.transactions[1].outputs_data[0])) },
            omni: pin(binaries.omnilock),
            joy: joyIdentity.dependencies.map(dep => ({ ...dep, codeHash: dep.typeHash, hashType: "type" })),
          },
          feePolicy: { platform: U.scriptToHash(locks[0]), rateBps: 30, communityBps: 2000 },
        });
        await verifyExchangeManifest(rpc, manifest);
        native.write(join(evidence, "exchange-manifest.json"), manifest);
        exchange = { manifest, path: join(evidence, "exchange.sqlite") };
        if (productGate || browserGate) {
          const index = genesisCellbase.outputs.findIndex(({ lock }) => lock.args === locks[2].args && lock.code_hash === locks[2].codeHash);
          assert(index >= 0, "Missing isolated product funding");
          exchangeProductContext = { exchange, rpc, rpcAddress, commit, indexerReady, smtTool, secp, joy, token: locate(xudtBinary),
            funding: fund(point(genesisCellbase.hash, index), BigInt(genesisCellbase.outputs[index].capacity)) };
        }
      }
      const result = await qualifyFeeCollectors({ funding, code: { collector: locate(binaries.fee_collector), order: locate(binaries.funded_order_fee),
        vault: locate(binaries.maker_vault_fee) }, token: locate(xudtBinary),
        secp, genesis: genesis.header.hash, registration: { dep: record, type: publish(owner).outputs[0].type, beneficiary: recipient },
        rpc, commit, indexerReady, smtTool, rpcAddress, joy, exchange, omni: binaries.omnilock ? locate(binaries.omnilock) : undefined,
        launch: feeLaunchBuild ? { market: locate(binaries.fee_market_lock), custody: locate(binaries.fee_custody_lock),
          initializer: locate(binaries.fee_market_initializer) } : undefined });
      const { finish, ...report } = result;
      collectors = report;
      collectorExit = finish;
    }
    const revoke = transaction(fund(record.outPoint, 190n * UNIT), [secp, dependency], [output(190n * UNIT - fee, owner)]);
    revoke.witnesses = signGroup(keys[0], U.rawTransactionToHash(revoke), [{ lock: "", inputType: "", outputType: "" }]);
    const revoked = await commit(revoke);
    assert.notEqual((await rpc("get_live_cell", [snake(record.outPoint), true])).status, "live");
    registration = { codeHash, authorized, verified, revoked, collectors: collectorExit ? { ...collectors, ...await collectorExit() } : undefined };
    console.log(`Community registration: ${authorized.txHash}; authenticated lookup: ${verified.txHash}; revocation: ${revoked.txHash}`);
  }
  let market, vault;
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
      mintFunding: fund(point(created.txHash, probeOutputs.length + Number(Boolean(communityPath))), marketFunding),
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
        ...(binaries.funded_order && !exchangeGate ? { fundedOrder: lookupCode(binaries.funded_order) } : {}),
        ...(binaries.sudt ? { sudt: lookupCode(binaries.sudt) } : {}),
      },
      ...(binaries.funded_order && !exchangeGate ? { orderFunding: (() => {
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
    if (binaries.maker_vault && !exchangeGate) {
      const executable = lookupCode(binaries.maker_vault);
      const token = lookupCode(readFileSync(join(native.ROOT, "vendor/ickb/build/release/xudt")));
      const sharedDependency = outPoint => {
        const transaction = genesis.transactions.find(tx => tx.hash === outPoint.txHash);
        const at = Number(BigInt(outPoint.index));
        const output = transaction.outputs[at];
        const data = transaction.outputs_data[at];
        return { outPoint, capacity: output.capacity, occupied: native.occupied({ ...native.camel(output), data }), bytes: b(data).length };
      };
      const groupData = b(genesis.transactions[1].outputs_data[Number(BigInt(secp.outPoint.index))]);
      const groupEntries = Array.from({ length: groupData.readUInt32LE(0) }, (_, index) => {
        const offset = 4 + index * 36;
        return sharedDependency(point(hx(groupData.subarray(offset, offset + 32)), groupData.readUInt32LE(offset + 32)));
      });
      const orderModes = [["compact", binaries.funded_order], ["baseline", binaries.baseline_order]].flatMap(([name, binary]) => {
        if (!binary) return [];
        const code = lookupCode(binary);
        return [{ name, codeHash: code.script.codeHash, deps: [secp, token.dep, code.dep], bytes: binary.length,
          sharedCode: sharedDependency(code.dep.outPoint) }];
      });
      const index = genesisCellbase.outputs.findIndex(({ lock }) => lock.args === locks[2].args &&
        lock.code_hash === locks[2].codeHash && lock.hash_type === locks[2].hashType);
      assert(index >= 0, "Independent vault funding unavailable");
      vault = await qualifyMakerVault({ funding: fund(point(genesisCellbase.hash, index), BigInt(genesisCellbase.outputs[index].capacity)),
        deps: [secp, token.dep, executable.dep], codeHash: executable.script.codeHash, tokenCode: token.script,
        genesis: genesis.header.hash, rpc, commit, indexerReady, orderModes,
        sharedCode: sharedDependency(executable.dep.outPoint),
        commonDependencies: [sharedDependency(token.dep.outPoint), sharedDependency(secp.outPoint), ...groupEntries],
        restart: async () => {
          await stopNode();
          node = startNode();
          assert.equal((await readGenesis()).header.hash, genesis.header.hash);
          await indexerReady();
        },
      });
      for (const run of vault.results) console.log(`Vault filled ${run.levels} levels in ${run.fill.transaction.hash} (${BigInt(run.cycleEstimate)} cycles, ${run.signedBytes} bytes)`);
    }
  }
  const product = productGate ? await qualifyExchangeProduct(exchangeProductContext) : undefined;
  const browser = browserGate ? await (await import("./qualify-exchange-browser.mjs")).qualifyExchangeBrowser(exchangeProductContext, evidence) : undefined;
  const result = { genesis: genesis.header.hash, probeHash, created, committed, vectors, custody, market, vault, fees, registration, product, browser };
  native.write(join(evidence, "qualification.json"), result);
  console.log(`${vectors.length} reserve vectors committed on isolated CKB: ${committed.txHash} (${BigInt(committed.cycles)} cycles)`);
} finally {
  console.log(`Evidence: ${evidence}`);
  await stopNode();
}
