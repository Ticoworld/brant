import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { fixedCurveReserve } from "../../../apps/trade-testnet/lib/v2-engine/fixed-curve.ts";
import { decodeFixedCustodyState } from "../../../apps/trade-testnet/lib/v2-engine/fixed-custody.ts";
import { buildFixedMarketLaunch, buildFixedCustodyWithdrawal } from "../../../apps/trade-testnet/lib/v2-engine/fixed-market-transaction.ts";
import { recoverFixedMarket } from "../../../apps/trade-testnet/lib/v2-engine/fixed-market-recovery.ts";
import { prepareFixedMarketTrade } from "../../../apps/trade-testnet/lib/v2-engine/fixed-market-review.ts";
import { fixedTradeReservations } from "../../../apps/trade-testnet/lib/v2-engine/fixed-trade-reservations.ts";
import { signExchangeReview } from "../../../apps/trade-testnet/lib/v2-engine/exchange-wallet.ts";

const require = createRequire(import.meta.url);
const { U, b, hx, le, hex, hash, locks, keys, UNIT, fee } = require("../../rebuild/native/src/lib.cjs");
const { ccc } = require("../../rebuild/native/node_modules/@ckb-ccc/core");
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
                                      restart, indexerReady, rpcAddress, reservationPath }) {
  const tokenUnit = 10n ** 18n;
  const terms = {
    supply: 1_000_000_000n * tokenUnit,
    linearReserve: 100_000n * UNIT,
    quadraticReserve: 900_000n * UNIT,
    capacityFloor: 300n * UNIT,
  };
  const walletKey = hx(randomBytes(32));
  const wallet = { ...locks[0], args: "0x" + U.blake160(U.privateKeyToPublicKey(walletKey), "hex") };
  const ownerHash = U.scriptToHash(wallet);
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
  const dependencies = await Promise.all(marketDeps.map(async ({ outPoint }) => {
    const live = await readLive(outPoint);
    assert.equal(live.status, "live");
    return { outPoint, dataHash: hash(b(live.cell.data.content)) };
  }));
  const walletWitness = ccc.WitnessArgs.from({ lock: "0x" + "00".repeat(65) }).toHex();
  const feeRate = BigInt((await rpc("tx_pool_info")).min_fee_rate);
  const walletReview = { owner: wallet, deps: marketDeps, genesis: genesisHash, dependencies, feeRate, walletWitness };
  class FixtureClient extends ccc.ClientPublicTestnet {
    async getKnownScript(script) {
      if (script === ccc.KnownScript.Secp256k1Blake160) {
        return { codeHash: locks[0].codeHash, hashType: "type", cellDeps: [{ cellDep: ccc.CellDep.from(secp) }] };
      }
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
  assert.equal(boughtCells[0].capacity, terms.capacityFloor + launch.reserve + buy.gross);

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
  assert.equal(soldCells[0].capacity, terms.capacityFloor + fixedCurveReserve(terms, seedQuantity + outstanding));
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
  const recoveryScope = { initialization: minted.txHash, genesis: genesisHash,
    marketCode: chainCodes.market.script.codeHash, custodyCode: chainCodes.custody.script.codeHash,
    initializerCode: chainCodes.initializer.script.codeHash, tokenCode: chainCodes.xudt.script.codeHash };
  await restart();
  const recovered = await recoverFixedMarket(rpc, recoveryScope);
  const recoveredOwner = recovered.positions.find(entry => entry.owner_lock_hash === ownerHash);
  assert.equal(recoveredOwner?.balance, outstanding.toString());
  const independentProof = generateProof(recovered.domain, 5, recovered.positions, [
    position(0n, BigInt(recoveredOwner.revision) + 1n),
  ]);
  const withdrawal = buildFixedCustodyWithdrawal({ quantity: outstanding,
    custodyCells: recovered.custodyCells, wallet: [soldCells[4], topupCell], owner: wallet,
    deps: [secp, chainCodes.xudt.dep, chainCodes.custody.dep], proof: independentProof, fee });
  const withdrawn = await commit(sign(withdrawal.tx, 2, 2, walletKey));
  const marketLive = await readLive(soldCells[0].outPoint);
  const xudtLive = await readLive({ txHash: withdrawn.txHash, index: "0x2" });
  const custodyLive = await readLive({ txHash: withdrawn.txHash, index: "0x0" });
  assert.equal(marketLive.status, "live");
  assert.equal(xudtLive.status, "live");
  assert.equal(custodyLive.status, "live");
  assert.equal(xudtLive.cell.data.content, hx(le(outstanding, 16)));
  assert.equal(decodeFixedCustodyState(b(custodyLive.cell.data.content)).amount, seedQuantity);
  assert.equal(decodeFixedCustodyState(b(marketLive.cell.data.content)).amount + seedQuantity + outstanding, terms.supply);
  await indexerReady();
  const afterExit = await recoverFixedMarket(rpc, recoveryScope);
  assert.equal(afterExit.positions.find(entry => entry.owner_lock_hash === ownerHash)?.balance, "0");
  assert.equal(afterExit.positions.find(entry => entry.owner_lock_hash === ownerHash)?.revision, "3");
  return { terms, domain, minted, bought, sold, withdrawn,
    seedQuantity, boughtAmount, soldAmount, withdrawnAmount: outstanding, buyGross: buy.gross, sellGross: sell.gross,
    withdrawalTokenCapacity: withdrawal.tokenCapacity, buyNetworkFee: buy.fee, sellNetworkFee: sell.fee, feeRate,
    recoveredBeforeExit: recovered.positions, recoveredAfterExit: afterExit.positions };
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
