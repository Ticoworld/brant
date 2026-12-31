import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes, sign as signAssertion } from "node:crypto";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { fixedCurveReserve } from "../../../apps/trade-testnet/lib/v2-engine/fixed-curve.ts";
import { decodeFixedCustodyState, encodeFixedCustodyState } from "../../../apps/trade-testnet/lib/v2-engine/fixed-custody.ts";
import { buildFixedMarketLaunch, buildFixedCustodyWithdrawal, buildFixedFeeClaim, buildFixedMarketTrade, quoteFixedMarketTrade } from "../../../apps/trade-testnet/lib/v2-engine/fixed-market-transaction.ts";
import { accruedFixedFees, decodeFixedMarketState } from "../../../apps/trade-testnet/lib/v2-engine/fixed-market-fees.ts";
import { recoverFixedMarket } from "../../../apps/trade-testnet/lib/v2-engine/fixed-market-recovery.ts";
import { prepareFixedMarketTrade } from "../../../apps/trade-testnet/lib/v2-engine/fixed-market-review.ts";
import { fixedTradeReservations } from "../../../apps/trade-testnet/lib/v2-engine/fixed-trade-reservations.ts";
import { signExchangeReview } from "../../../apps/trade-testnet/lib/v2-engine/exchange-wallet.ts";
import { signReviewedJoyIdMainKey } from "../../../apps/trade-testnet/lib/v2-engine/isolated-joyid-main-key.ts";
import { verifyJoyIdDependencies } from "../../../apps/trade-testnet/scripts/verify-p13c-joyid-dependencies.mjs";
import { qualifyFundedOrders } from "./qualify-funded-orders.mjs";

const require = createRequire(import.meta.url);
const { U, b, hx, le, hex, hash, locks, keys, UNIT, fee, snake } = require("../../rebuild/native/src/lib.cjs");
const { ccc } = require("../../rebuild/native/node_modules/@ckb-ccc/core");
const { Wallet } = createRequire(require.resolve("../../rebuild/native/node_modules/@ckb-ccc/core"))("ethers");
const signGroup = require("../../rebuild/native/node_modules/@nervosnetwork/ckb-sdk-core/lib/signWitnessGroup.js").default;

function committedCell(receipt, output, index, data) {
  return { outPoint: { txHash: receipt.txHash, index: hex(index) },
    capacity: BigInt(output.capacity), lock: output.lock, type: output.type, data };
}

function sign(tx, first, count, key) {
  const walletWitnesses = tx.witnesses.slice(first + 1, first + count);
  const original = ccc.Transaction.from(tx).getWitnessArgs(first);
  const group = [{ lock: "", inputType: original?.inputType ?? "", outputType: original?.outputType ?? "" },
    ...walletWitnesses, ...tx.witnesses.slice(tx.inputs.length)];
  const hashValue = U.rawTransactionToHash(tx);
  const signatureWitness = signGroup(key, hashValue, group)[0];
  return { ...tx, witnesses: tx.witnesses.map((witness, index) => index === first ? signatureWitness : witness) };
}

export async function qualifyMarket({ mintFunding, secp, chainCodes, genesisHash, commit, rpc, smtTool,
                                      restart, indexerReady, rpcAddress, reservationPath, settleCompetingTrades,
                                      qualifyJoyId, orderFunding }) {
  const tokenUnit = 10n ** 18n;
  const withFees = process.env.BRANT_PHASE2_WITH_FEES === "1";
  const terms = {
    supply: 1_000_000_000n * tokenUnit,
    linearReserve: 100_000n * UNIT,
    quadraticReserve: 900_000n * UNIT,
    capacityFloor: (withFees ? 500n : 300n) * UNIT,
  };
  const walletKey = hx(randomBytes(32));
  const wallet = { ...locks[0], args: "0x" + U.blake160(U.privateKeyToPublicKey(walletKey), "hex") };
  const ownerHash = U.scriptToHash(wallet);
  const feeTerms = withFees ? [
    { lockHash: U.scriptToHash(locks[0]), bps: 30n },
    { lockHash: ownerHash, bps: 20n },
    { lockHash: U.scriptToHash(locks[2]), bps: 25n },
    { lockHash: "0x" + "00".repeat(32), bps: 0n },
  ] : undefined;
  const fragment = 75n * UNIT;
  const split = {
    version: "0x0", headerDeps: [], cellDeps: [secp],
    inputs: [{ previousOutput: mintFunding.outPoint, since: "0x0" }],
    outputs: [
      { lock: wallet, capacity: hex(fragment) },
      { lock: wallet, capacity: hex(fragment) },
      { lock: locks[0], capacity: hex(mintFunding.capacity - fragment * 2n - fee) },
    ],
    outputsData: ["0x", "0x", "0x"], witnesses: ["0x"],
  };
  const splitReceipt = await commit(sign(split, 0, 1, keys[0]));
  const fragments = split.outputs.map((cell, index) => committedCell(splitReceipt, cell, index, "0x"));
  const seedQuantity = tokenUnit / 3n;
  const seedOwner = { owner_lock_hash: U.scriptToHash(locks[0]), balance: seedQuantity.toString(), revision: "0", active: true };
  const generateProof = (domain, op, owners, updates) => JSON.parse(execFileSync(smtTool, ["proof-phase2", "-"], {
    input: JSON.stringify({ domain, op, owners, updates }),
  }));
  const marketDeps = [secp, chainCodes.xudt.dep, chainCodes.market.dep, chainCodes.custody.dep];
  const launch = await buildFixedMarketLaunch({
    wallet: [fragments[2]], owner: locks[0], fee, terms, quantity: seedQuantity, genesis: genesisHash,
    fees: feeTerms,
    deps: [...marketDeps, chainCodes.initializer.dep],
    codes: Object.fromEntries(Object.entries(chainCodes).map(([name, code]) => [name, code.script.codeHash])),
    prove: domain => generateProof(domain, 0, [], [seedOwner]),
  });
  const { tx: mint, domain } = launch;
  const minted = await commit(sign(mint, 0, 1, keys[0]));
  const mintedCells = mint.outputs.map((cell, index) => committedCell(minted, cell, index, mint.outputsData[index]));
  const position = (balance, revision) => ({ owner_lock_hash: ownerHash, balance: balance.toString(),
    revision: revision.toString(), active: balance > 0n });
  const prove = (op, old, next) => generateProof(domain, op, old ? [seedOwner, old] : [seedOwner], [next]);
  const readLive = point => rpc("get_live_cell", [{ tx_hash: point.txHash, index: point.index }, true]);
  const loadDependencies = deps => Promise.all(deps.map(async ({ outPoint }) => {
    const live = await readLive(outPoint);
    assert.equal(live.status, "live");
    return { outPoint, dataHash: hash(b(live.cell.data.content)) };
  }));
  const dependencies = await loadDependencies(marketDeps);
  const walletWitness = ccc.WitnessArgs.from({ lock: "0x" + "00".repeat(65) }).toHex();
  const feeRate = BigInt((await rpc("tx_pool_info")).min_fee_rate);
  const walletReview = { owner: wallet, deps: marketDeps, genesis: genesisHash, dependencies, feeRate, walletWitness };
  let verifiedJoy;
  class FixtureClient extends ccc.ClientPublicTestnet {
    async getKnownScript(script) {
      if (script === ccc.KnownScript.Secp256k1Blake160) {
        return { codeHash: locks[0].codeHash, hashType: "type", cellDeps: [{ cellDep: ccc.CellDep.from(secp) }] };
      }
      if (script === ccc.KnownScript.OmniLock && chainCodes.omni) {
        return { ...chainCodes.omni.script, cellDeps: [secp, chainCodes.omni.dep].map(dep => ({ cellDep: ccc.CellDep.from(dep) })) };
      }
      if (script === ccc.KnownScript.JoyId && verifiedJoy) {
        return { codeHash: verifiedJoy.lockCodeHash, hashType: "type",
          cellDeps: verifiedJoy.dependencies.map(dep => ({ cellDep: ccc.CellDep.from(dep) })) };
      }
      if (script === ccc.KnownScript.PWLock) return {
        codeHash: "0x58c5f491aba6d61678b7cf7edf4910b1f5e00ec0cde2f42e0abb4fd9aff25a63",
        hashType: "type", cellDeps: [],
      };
      return super.getKnownScript(script);
    }
  }
  const signer = new ccc.SignerCkbPrivateKey(new FixtureClient({ url: rpcAddress, fallbacks: [] }), walletKey);
  const boughtAmount = 520_000n * tokenUnit + tokenUnit / 3n;
  const boughtPosition = position(boughtAmount, 1n);
  const buyDraft = { ...walletReview, side: "buy", quantity: boughtAmount,
    marketCells: mintedCells.slice(0, 4), proof: prove(1, undefined, boughtPosition) };
  using db = new DatabaseSync(reservationPath);
  const store = fixedTradeReservations(db);
  const scope = { genesis: genesisHash, owner: ownerHash };
  const earlierReview = store.reserve(scope, `0x${"01".repeat(32)}`, [fragments[0].outPoint]);
  let handle;
  const reservations = async () => store.points(scope, handle);
  await indexerReady();
  await assert.rejects(prepareFixedMarketTrade(rpc, buyDraft, reservations), /Insufficient unreserved/);
  assert.throws(() => store.reserve(scope, `0x${"02".repeat(32)}`, fragments.slice(0, 2).map(cell => cell.outPoint)), /reserved/);
  assert.equal(store.points(scope).size, 1);
  store.releaseUnsigned(earlierReview);
  const buy = await prepareFixedMarketTrade(rpc, buyDraft, reservations);
  assert.equal(buy.wallet.length, 2);
  assert(buy.gross + buy.fee + 61n * UNIT > fragment, "Fixture must require both funding fragments");
  const newerReview = store.reserve(scope, `0x${"03".repeat(32)}`, [fragments[0].outPoint]);
  await assert.rejects(buy.recheck(), /reserved/);
  store.releaseUnsigned(newerReview);
  handle = store.reserve(scope, buy.tx.hash(), buy.wallet.map(cell => cell.outPoint));
  const buyInputs = [...mintedCells.slice(0, 4), ...buy.wallet];
  const approved = await signExchangeReview(signer, buy.tx, { ...walletReview,
    owner: ccc.Script.from(wallet), inputs: buyInputs, walletIndex: 4, verifyLive: buy.recheck });
  const rawBuy = nativeTx(buy.tx);
  const signedBuy = nativeTx(approved);
  assert.equal(ccc.Transaction.from(signedBuy).estimateFee(feeRate), buy.fee);
  const zeroGross = async (side, cells, funding, prior, next) => {
    const delta = side === "buy" ? 1n : -1n;
    const market = decodeFixedMarketState(cells[0].lock.args, cells[0].data);
    assert.equal(fixedCurveReserve(terms, terms.supply - market.inventory + delta), market.reserve);
    const proof = prove(side === "buy" ? 1 : 4, prior, next);
    assert.throws(() => quoteFixedMarketTrade(cells[0], side, 1n), /rounds to zero shannons/);
    assert.throws(() => buildFixedMarketTrade({ marketCells: cells, wallet: funding, owner: wallet,
      side, quantity: 1n, proof, fee, deps: marketDeps }), /rounds to zero shannons/);
    const custody = decodeFixedCustodyState(b(cells[2].data));
    const outputsData = cells.map(cell => cell.data);
    outputsData[0] = hx(Buffer.concat([Buffer.from(encodeFixedCustodyState(market.inventory - delta, market.custodyMarker)),
      b(cells[0].data).subarray(48)]));
    outputsData[2] = hx(Buffer.from(encodeFixedCustodyState(custody.amount + delta, b(proof.new_root))));
    const tx = sign({ version: "0x0", headerDeps: [], cellDeps: marketDeps,
      inputs: [...cells, ...funding].map(cell => ({ previousOutput: cell.outPoint, since: "0x0" })),
      outputs: [...cells.map(({ capacity, lock, type }) => ({ capacity: hex(capacity), lock, type })),
        { capacity: hex(funding.reduce((total, cell) => total + cell.capacity, 0n) - fee), lock: wallet }],
      outputsData: [...outputsData, "0x"], witnesses: [...Array(4 + funding.length).fill("0x"), proof.contract_witness.hex],
    }, 4, funding.length, walletKey);
    let rejection;
    await assert.rejects(rpc("estimate_cycles", [snake(tx)]), error => {
      rejection = error.message;
      return rejection.includes("Inputs[0].Lock") && rejection.includes(`${chainCodes.market.script.codeHash.slice(2)}.html#8`);
    });
    return rejection;
  };
  const zeroGrossBuy = await zeroGross("buy", mintedCells.slice(0, 4), fragments.slice(0, 2),
    undefined, position(1n, 1n));
  store.markSubmitted(handle);
  assert.throws(() => store.releaseUnsigned(handle), /canonical reconciliation/);
  assert.equal(await store.reconcile(handle, rpc), false);
  {
    using reopen = new DatabaseSync(reservationPath);
    assert.equal(fixedTradeReservations(reopen).points(scope).size, 2);
  }
  const bought = await commit(signedBuy);
  assert.equal(await store.reconcile(handle, rpc), true);
  assert.equal(store.points(scope).size, 0);
  handle = undefined;
  const boughtCells = rawBuy.outputs.map((cell, index) => committedCell(bought, cell, index, rawBuy.outputsData[index]));
  assert.equal(boughtCells[0].capacity, terms.capacityFloor + launch.reserve + buy.gross + launch.marketFee + buy.marketFee);
  const zeroGrossSell = await zeroGross("sell", boughtCells.slice(0, 4), boughtCells.slice(4),
    boughtPosition, position(boughtAmount - 1n, 2n));

  const soldAmount = 66_113n * tokenUnit + tokenUnit / 7n;
  const outstanding = boughtAmount - soldAmount;
  const soldPosition = position(outstanding, 2n);
  await indexerReady();
  const sell = await prepareFixedMarketTrade(rpc, { ...walletReview, side: "sell", quantity: soldAmount,
    marketCells: boughtCells.slice(0, 4), proof: prove(4, boughtPosition, soldPosition) }, reservations);
  const rawSell = nativeTx(sell.tx);
  const signedSell = sign(rawSell, 4, sell.wallet.length, walletKey);
  assert.equal(ccc.Transaction.from(signedSell).estimateFee(feeRate), sell.fee);
  const sold = await commit(signedSell);
  const soldCells = rawSell.outputs.map((cell, index) => committedCell(sold, cell, index, rawSell.outputsData[index]));
  const marketFees = launch.marketFee + buy.marketFee + sell.marketFee;
  assert.equal(soldCells[0].capacity, terms.capacityFloor + fixedCurveReserve(terms, seedQuantity + outstanding) + marketFees);
  assert.equal(buy.gross - sell.gross + launch.reserve, fixedCurveReserve(terms, seedQuantity + outstanding));

  // Combine additional independently funded CKB with the sale change to pay
  // the xUDT occupied capacity. This consumes no market inventory cells.
  const topup = {
    version: "0x0", headerDeps: [], cellDeps: [secp], witnesses: ["0x"],
    inputs: [{ previousOutput: mintedCells[4].outPoint, since: "0x0" }],
    outputs: [{ lock: wallet, capacity: hex(200n * UNIT) },
      { lock: locks[0], capacity: hex(mintedCells[4].capacity - 200n * UNIT - fee) }],
    outputsData: ["0x", "0x"],
  };
  const added = await commit(sign(topup, 0, 1, keys[0]));
  const topupCell = committedCell(added, topup.outputs[0], 0, "0x");
  let issuerChange = committedCell(added, topup.outputs[1], 1, "0x");
  let claim;
  if (withFees) {
    const tx = buildFixedFeeClaim({ marketCells: soldCells.slice(0, 2), wallet: [issuerChange], owner: locks[0],
      deps: marketDeps, quantity: 1n, fee });
    claim = await commit(sign(tx, 2, 1, keys[0]));
    assert.equal(BigInt(tx.outputs[0].capacity), soldCells[0].capacity - 1n);
    issuerChange = committedCell(claim, tx.outputs[2], 2, "0x");
  }
  const recoveryScope = { initialization: minted.txHash, genesis: genesisHash,
    marketCode: chainCodes.market.script.codeHash, custodyCode: chainCodes.custody.script.codeHash,
    initializerCode: chainCodes.initializer.script.codeHash, tokenCode: chainCodes.xudt.script.codeHash };
  await restart();
  const recovered = await recoverFixedMarket(rpc, recoveryScope);
  await assert.rejects(recoverFixedMarket(rpc, {...recoveryScope, genesis: `0x${"00".repeat(32)}`}), /Wrong market genesis/);
  if (withFees) assert.equal(accruedFixedFees(recovered.fees.state), marketFees - 1n);
  const recoveredOwner = recovered.positions.find(entry => entry.owner_lock_hash === ownerHash);
  assert.equal(recoveredOwner?.balance, outstanding.toString());
  const independentProof = generateProof(recovered.domain, 5, recovered.positions, [
    position(0n, BigInt(recoveredOwner.revision) + 1n),
  ]);
  const withdrawal = buildFixedCustodyWithdrawal({ quantity: outstanding,
    custodyCells: recovered.custodyCells, wallet: [soldCells[4], topupCell], owner: wallet,
    deps: [secp, chainCodes.xudt.dep, chainCodes.custody.dep], proof: independentProof, fee });
  const withdrawn = await commit(sign(withdrawal.tx, 2, 2, walletKey));
  const marketLive = await readLive(recovered.marketCells[0].outPoint);
  const xudtLive = await readLive({ txHash: withdrawn.txHash, index: "0x2" });
  const custodyLive = await readLive({ txHash: withdrawn.txHash, index: "0x0" });
  assert.equal(marketLive.status, "live");
  assert.equal(xudtLive.status, "live");
  assert.equal(custodyLive.status, "live");
  assert.equal(xudtLive.cell.data.content, hx(le(outstanding, 16)));
  assert.equal(decodeFixedCustodyState(b(custodyLive.cell.data.content)).amount, seedQuantity);
  assert.equal(decodeFixedMarketState(recovered.marketCells[0].lock.args, marketLive.cell.data.content).inventory +
    seedQuantity + outstanding, terms.supply);
  await indexerReady();
  const afterExit = await recoverFixedMarket(rpc, recoveryScope);
  assert.equal(afterExit.positions.find(entry => entry.owner_lock_hash === ownerHash)?.balance, "0");
  assert.equal(afterExit.positions.find(entry => entry.owner_lock_hash === ownerHash)?.revision, "3");
  let walletClaim;
  if (withFees) {
    const amount = afterExit.fees.state.accrued[1];
    assert(amount > 0n);
    const walletFunds = committedCell(withdrawn, withdrawal.tx.outputs[3], 3, "0x");
    const tx = buildFixedFeeClaim({ marketCells: afterExit.marketCells.slice(0, 2), wallet: [walletFunds], owner: wallet,
      deps: marketDeps, quantity: amount, fee });
    walletClaim = await commit(sign(tx, 2, 1, walletKey));
    await indexerReady();
    const afterClaims = await recoverFixedMarket(rpc, recoveryScope);
    assert.equal(afterClaims.reserve, recovered.reserve);
    assert.equal(afterClaims.fees.state.accrued[1], 0n);
    assert.equal(afterClaims.fees.state.accrued[0], afterExit.fees.state.accrued[0]);
    assert.equal(accruedFixedFees(afterClaims.fees.state) + amount + 1n, marketFees);
  }
  let race, orderTakerSigner, orderTakerDeps = [];
  if (chainCodes.omni) {
    const evm = Wallet.createRandom();
    class NativeOmniSigner extends ccc.SignerEvm {
      async isConnected() { return true; }
      async getEvmAccount() { return evm.address.toLowerCase(); }
      async signMessageRaw(message) { return evm.signMessage(message); }
    }
    const omni = new NativeOmniSigner(new FixtureClient({ url: rpcAddress, fallbacks: [] }));
    orderTakerSigner = omni;
    orderTakerDeps = [chainCodes.omni.dep];
    const omniOwner = (await omni.getRecommendedAddressObj()).script;
    const omniFunding = {
      version: "0x0", headerDeps: [], cellDeps: [secp], witnesses: ["0x"],
      inputs: [{ previousOutput: issuerChange.outPoint, since: "0x0" }],
      outputs: [{ capacity: hex(250n * UNIT), lock: omniOwner },
        { capacity: hex(issuerChange.capacity - 250n * UNIT - fee), lock: locks[0] }],
      outputsData: ["0x", "0x"],
    };
    const omniFunded = await commit(sign(omniFunding, 0, 1, keys[0]));
    issuerChange = committedCell(omniFunded, omniFunding.outputs[1], 1, "0x");
    await indexerReady();
    const snapshot = await recoverFixedMarket(rpc, recoveryScope);
    const omniDeps = [...marketDeps, chainCodes.omni.dep];
    const omniReview = { ...walletReview, owner: omniOwner, deps: omniDeps, dependencies: await loadDependencies(omniDeps),
      walletWitness: ccc.WitnessArgs.from({ lock: "0x" + "00".repeat(85) }).toHex() };
    const contenders = [
      { ...walletReview, owner: ccc.Script.from(wallet), signer, amount: 101n * tokenUnit + tokenUnit / 3n },
      { ...omniReview, signer: omni, amount: 202n * tokenUnit + tokenUnit / 7n },
    ];
    const approve = async (current, trader) => {
      const hashValue = trader.owner.hash();
      const previous = current.positions.find(record => record.owner_lock_hash === hashValue);
      const next = { owner_lock_hash: hashValue,
        balance: (BigInt(previous?.balance ?? 0) + trader.amount).toString(),
        revision: (BigInt(previous?.revision ?? 0) + 1n).toString(), active: true };
      const review = await prepareFixedMarketTrade(rpc, { ...trader, side: "buy", marketCells: current.marketCells,
        quantity: trader.amount, proof: generateProof(current.domain, 1, current.positions, [next]) },
      async () => new Set());
      const signed = await signExchangeReview(trader.signer, review.tx, { ...trader,
        inputs: [...current.marketCells, ...review.wallet], walletIndex: 4, verifyLive: review.recheck });
      assert.equal(signed.estimateFee(feeRate), review.fee);
      return nativeTx(signed);
    };
    const attempts = await Promise.all(contenders.map(trader => approve(snapshot, trader)));
    assert.equal(attempts[0].inputs[0].previousOutput.txHash, attempts[1].inputs[0].previousOutput.txHash);
    const result = await settleCompetingTrades(...attempts);
    await indexerReady();
    const current = await recoverFixedMarket(rpc, recoveryScope);
    const oldMarketCell = await readLive(snapshot.marketCells[0].outPoint);
    assert.notEqual(oldMarketCell.status, "live");
    const loser = contenders[1 - result.winner];
    const retry = await commit(await approve(current, loser));
    await indexerReady();
    const completed = await recoverFixedMarket(rpc, recoveryScope);
    for (const trader of contenders) {
      assert.equal(completed.positions.find(record => record.owner_lock_hash === trader.owner.hash())?.balance, trader.amount.toString());
    }
    race = { ...result, retry, positions: completed.positions };
  }
  let joy;
  if (qualifyJoyId) {
    await indexerReady();
    verifiedJoy = await verifyJoyIdDependencies(rpc, genesisHash, { localGenesisTypes: true });
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const jwk = publicKey.export({ format: "jwk" });
    const coordinates = Buffer.concat([Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
    const joyOwner = ccc.Script.from({ codeHash: verifiedJoy.lockCodeHash, hashType: "type",
      args: "0x0001" + ccc.hashCkb(coordinates).slice(2, 42) });
    const joyAddress = new ccc.Address(joyOwner, "ckt");
    const origin = "https://joyid-fixture.test";
    const sha256 = data => createHash("sha256").update(data).digest();
    function assertion(digest) {
      const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get",
        challenge: Buffer.from(digest).toString("base64url"), origin, crossOrigin: false }));
      const auth = Buffer.concat([sha256(new URL(origin).hostname), Buffer.from([5, 0, 0, 0, 1])]);
      const signature = signAssertion("sha256", Buffer.concat([auth, sha256(clientData)]),
        { key: privateKey, dsaEncoding: "ieee-p1363" });
      return { alg: -7, message: Buffer.concat([auth, clientData]).toString("base64url"), signature: signature.toString("base64url") };
    }
    const witnessBytes = 129 + Buffer.from(assertion("0".repeat(64)).message, "base64url").length;
    const joySigner = {
      client: new FixtureClient({ url: rpcAddress, fallbacks: [] }),
      type: ccc.SignerType.CKB,
      signType: ccc.SignerSignType.JoyId,
      async isConnected() { return true; },
      async getRecommendedAddressObj() { return joyAddress; },
      async getIdentity() { return JSON.stringify({ keyType: "main_key", publicKey: coordinates.toString("hex") }); },
      signOnlyTransaction(tx) {
        return signReviewedJoyIdMainKey(tx, tx.inputs.map(input => input.cellOutput.lock),
          { lock: joyOwner, coordinates }, async digest => assertion(digest), origin);
      },
    };
    if (process.env.BRANT_PHASE22_JOYID === "1") {
      orderTakerSigner = joySigner;
      orderTakerDeps = verifiedJoy.dependencies.map(({ outPoint, depType }) => ({ outPoint, depType }));
    }
    const joyFunding = {
      version: "0x0", headerDeps: [], cellDeps: [secp], witnesses: ["0x"],
      inputs: [{ previousOutput: issuerChange.outPoint, since: "0x0" }],
      outputs: [{ capacity: hex(80n * UNIT), lock: joyOwner }, { capacity: hex(80n * UNIT), lock: joyOwner },
        { capacity: hex(issuerChange.capacity - 160n * UNIT - fee), lock: locks[0] }],
      outputsData: ["0x", "0x", "0x"],
    };
    const joyFunded = await commit(sign(joyFunding, 0, 1, keys[0]));
    await indexerReady();
    const beforeJoy = await recoverFixedMarket(rpc, recoveryScope);
    const deps = [...marketDeps, ...verifiedJoy.dependencies.map(({ outPoint, depType }) => ({ outPoint, depType }))];
    const volume = 520_000n * tokenUnit + tokenUnit / 7n;
    const joyHash = joyOwner.hash();
    const joyPosition = { owner_lock_hash: joyHash, balance: volume.toString(), revision: "1", active: true };
    const joyTerms = { ...walletReview, owner: joyOwner, deps, dependencies: await loadDependencies(deps),
      walletWitness: ccc.WitnessArgs.from({ lock: "0x" + "00".repeat(witnessBytes) }).toHex() };
    const joyReview = await prepareFixedMarketTrade(rpc, { ...joyTerms, side: "buy", marketCells: beforeJoy.marketCells,
      quantity: volume, proof: generateProof(beforeJoy.domain, 1, beforeJoy.positions, [joyPosition]),
    }, async () => new Set());
    assert.equal(joyReview.wallet.length, 2);
    const signed = await signExchangeReview(joySigner, joyReview.tx, { ...walletReview, owner: joyOwner,
      inputs: [...beforeJoy.marketCells, ...joyReview.wallet], walletIndex: 4, verifyLive: joyReview.recheck });
    const joyBought = await commit(nativeTx(signed));
    await indexerReady();
    const joyRecovered = await recoverFixedMarket(rpc, recoveryScope);
    assert.equal(joyRecovered.positions.find(record => record.owner_lock_hash === joyHash)?.balance, volume.toString());
    const sellQuantity = 45_999n * tokenUnit + tokenUnit / 3n;
    const finalAmount = volume - sellQuantity;
    const soldPosition = { ...joyPosition, balance: finalAmount.toString(), revision: "2" };
    const joySell = await prepareFixedMarketTrade(rpc, { ...joyTerms, side: "sell", marketCells: joyRecovered.marketCells,
      quantity: sellQuantity, proof: generateProof(joyRecovered.domain, 4, joyRecovered.positions, [soldPosition]) }, async () => new Set());
    const sellerSigned = await signExchangeReview(joySigner, joySell.tx, { ...joyTerms,
      inputs: [...joyRecovered.marketCells, ...joySell.wallet], walletIndex: 4, verifyLive: joySell.recheck });
    const joySold = await commit(nativeTx(sellerSigned));
    const issuerFunds = committedCell(joyFunded, joyFunding.outputs[2], 2, "0x");
    const extraFunding = {
      version: "0x0", headerDeps: [], cellDeps: [secp], witnesses: ["0x"],
      inputs: [{ previousOutput: issuerFunds.outPoint, since: "0x0" }],
      outputs: [{ capacity: hex(210n * UNIT), lock: joyOwner },
        { capacity: hex(issuerFunds.capacity - 210n * UNIT - fee), lock: locks[0] }],
      outputsData: ["0x", "0x"],
    };
    const addedFunds = await commit(sign(extraFunding, 0, 1, keys[0]));
    await indexerReady();
    const joyExitState = await recoverFixedMarket(rpc, recoveryScope);
    const rawJoySell = nativeTx(sellerSigned);
    const exitFunding = [committedCell(joySold, rawJoySell.outputs[4], 4, "0x"),
      committedCell(addedFunds, extraFunding.outputs[0], 0, "0x")];
    const exitDeps = [chainCodes.xudt.dep, chainCodes.custody.dep, ...verifiedJoy.dependencies];
    const exitProof = generateProof(joyExitState.domain, 5, joyExitState.positions, [
      { ...soldPosition, balance: "0", revision: "3", active: false },
    ]);
    const exit = buildFixedCustodyWithdrawal({ quantity: finalAmount, custodyCells: joyExitState.custodyCells,
      wallet: exitFunding, owner: joyOwner, deps: exitDeps, proof: exitProof, fee });
    const tx = ccc.Transaction.from(exit.tx);
    tx.setWitness(2, joyTerms.walletWitness);
    const exitSigned = await signExchangeReview(joySigner, tx, { ...joyTerms,
      inputs: [...joyExitState.custodyCells, ...exitFunding], walletIndex: 2,
      verifyLive: async () => {
        for (const cell of [...joyExitState.custodyCells, ...exitFunding]) {
          assert.equal((await readLive(cell.outPoint)).status, "live");
        }
      },
    });
    const joyWithdrawn = await commit(nativeTx(exitSigned));
    const exitToken = await readLive({ txHash: joyWithdrawn.txHash, index: "0x2" });
    assert.equal(exitToken.cell.data.content, hx(le(finalAmount, 16)));
    await indexerReady();
    const joyComplete = await recoverFixedMarket(rpc, recoveryScope);
    assert.equal(joyComplete.positions.find(record => record.owner_lock_hash === joyHash)?.balance, "0");
    joy = { funded: joyFunded, bought: joyBought, sold: joySold, withdrawn: joyWithdrawn,
      fundedCells: joyReview.wallet.length, position: joyPosition, withdrawnAmount: finalAmount };
  }
  const fundedOrders = orderFunding ? await qualifyFundedOrders({ orderFunding, secp, chainCodes, genesisHash,
    commit, rpc, restart, indexerReady, settleCompetingTrades, nativeTx, sign, committedCell,
    brantToken: committedCell(withdrawn, withdrawal.tx.outputs[2], 2, withdrawal.tx.outputsData[2]),
    wallet, walletKey, orderTakerSigner, orderTakerDeps, makerSigner: signer,
    orderReservationPath: `${reservationPath}.orders` }) : undefined;
  return { terms, domain, minted, bought, sold, withdrawn, fundedOrders,
    zeroGrossBuy, zeroGrossSell, seedQuantity, boughtAmount, soldAmount, withdrawnAmount: outstanding, buyGross: buy.gross, sellGross: sell.gross,
    withdrawalTokenCapacity: withdrawal.tokenCapacity, buyNetworkFee: buy.fee, sellNetworkFee: sell.fee, feeRate,
    recoveredBeforeExit: recovered.positions, recoveredAfterExit: afterExit.positions,
    marketFees, claim, walletClaim, race, joy };
}

function nativeTx(tx) {
  return { version: hex(tx.version), cellDeps: tx.cellDeps.map(dep => ({
    outPoint: { txHash: dep.outPoint.txHash, index: hex(dep.outPoint.index) }, depType: dep.depType,
  })), headerDeps: tx.headerDeps,
  inputs: tx.inputs.map(input => ({ previousOutput: { txHash: input.previousOutput.txHash, index: hex(input.previousOutput.index) },
    since: hex(input.since) })),
  outputs: tx.outputs.map(output => ({ capacity: hex(output.capacity), lock: output.lock, ...(output.type ? { type: output.type } : {}) })),
  outputsData: tx.outputsData, witnesses: tx.witnesses };
}
