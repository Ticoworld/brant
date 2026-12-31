import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { DatabaseSync } from "node:sqlite";
import { buildFundedOrder, buildFundedSweep, buildFundedExit } from "../../../apps/trade-testnet/lib/v2-engine/funded-orders.ts";
import { discoverFundedDepth, recoverFundedOrder } from "../../../apps/trade-testnet/lib/v2-engine/funded-order-recovery.ts";
import { reserveFundedOrderReview, signFundedOrderReview } from "../../../apps/trade-testnet/lib/v2-engine/funded-order-review.ts";
import { fixedTradeReservations } from "../../../apps/trade-testnet/lib/v2-engine/fixed-trade-reservations.ts";

const require = createRequire(import.meta.url);
const { U, b, hex, hx, keys, le, locks, snake, UNIT } = require("../../rebuild/native/src/lib.cjs");
const { ccc } = require("../../rebuild/native/node_modules/@ckb-ccc/core");

export async function qualifyFundedOrders({ orderFunding, secp, chainCodes, genesisHash, commit, rpc,
  restart, indexerReady, settleCompetingTrades, nativeTx, sign, committedCell, brantToken, wallet, walletKey,
  orderTakerSigner, orderTakerDeps, makerSigner, orderReservationPath }) {
  const fee = 10_000n;
  const { codeHash } = chainCodes.fundedOrder.script;
  const deps = [secp, chainCodes.xudt.dep, chainCodes.fundedOrder.dep, ...(chainCodes.sudt ? [chainCodes.sudt.dep] : []),
    ...orderTakerDeps];
  const issuer = locks[1], taker = orderTakerSigner ? (await orderTakerSigner.getRecommendedAddressObj()).script : locks[2];
  const feeRate = BigInt((await rpc("tx_pool_info")).min_fee_rate);
  const type = { ...(chainCodes.sudt ?? chainCodes.xudt).script, args: U.scriptToHash(issuer) };
  const issuedAmount = 9n * 10n ** 18n;
  const tokenCapacity = BigInt(8 + ccc.Script.from(taker).occupiedSize + ccc.Script.from(type).occupiedSize + 16) * UNIT;
  const split = {
    version: "0x0", headerDeps: [], cellDeps: deps, witnesses: ["0x"],
    inputs: [{ previousOutput: orderFunding.outPoint, since: "0x0" }],
    outputs: [{ lock: taker, type, capacity: hex(tokenCapacity) }, { lock: taker, capacity: hex(180n * UNIT) },
      { lock: taker, capacity: hex(180n * UNIT) }, { lock: wallet, capacity: hex(1800n * UNIT) },
      { lock: issuer, capacity: hex(orderFunding.capacity - 2160n * UNIT - tokenCapacity - fee) }],
    outputsData: [hx(le(issuedAmount, 16)), "0x", "0x", "0x", "0x"],
  };
  const issued = await commit(sign(split, 0, 1, keys[1]));
  const issuedCells = split.outputs.map((output, index) => committedCell(issued, output, index, split.outputsData[index]));
  const compact = process.env.BRANT_PHASE22_COMPACT === "1";
  const params = { codeHash, fee, deps, compact };
  const signed = async (build, key) => {
    const owner = build.inputs[build.walletIndex].lock;
    const signer = key === walletKey ? makerSigner : orderTakerSigner;
    return signer ? nativeTx(await signFundedOrderReview(signer, build, { owner, genesis: genesisHash, feeRate })) :
      sign(nativeTx(build.tx), build.walletIndex, build.inputs.length - build.walletIndex, key);
  };
  const measure = async (build, key, approved) => {
    approved ??= await signed(build, key);
    const receipt = await commit(approved);
    const tx = nativeTx(build.tx);
    const cells = tx.outputs.map((output, index) => ({ ...committedCell(receipt, output, index, tx.outputsData[index]),
      opening: build.openings[index] }));
    assert.equal(build.inputs.reduce((sum, cell) => sum + cell.capacity, 0n) - cells.reduce((sum, cell) => sum + cell.capacity, 0n), fee);
    return { receipt, cells, fee, serializedBytes: ccc.Transaction.from(approved).toBytes().length };
  };
  const askQuantity = 13n * 10n ** 17n + 1n;
  const ask = await measure(buildFundedOrder({ ...params, owner: wallet, wallet: [brantToken, issuedCells[3]],
    type: brantToken.type, side: "ask", quantity: askQuantity, quote: 18n * UNIT + 1n }), walletKey);
  const bidQuantity = 5n * 10n ** 17n;
  const bid = await measure(buildFundedOrder({ ...params, owner: wallet, wallet: [ask.cells.at(-1)],
    type, side: "bid", quantity: bidQuantity, quote: 8n * UNIT + 1n }), walletKey);
  const askFill = { cell: ask.cells[0], type: brantToken.type, quantity: 6n * 10n ** 17n };
  const bidFill = { cell: bid.cells[0], type, quantity: bidQuantity };
  const build = buildFundedSweep({ ...params, owner: taker, wallet: issuedCells.slice(0, 3), fills: [askFill, bidFill] });
  const unsigned = nativeTx(build.tx);
  const rejectOrder = async (transaction, code, input = 0) => {
    const fixture = await signed({ ...build, tx: ccc.Transaction.from(transaction) }, keys[2]);
    let rejection;
    await assert.rejects(rpc("estimate_cycles", [snake(fixture)]), error => {
      rejection = error.message;
      return rejection.includes(`Inputs[${input}].Lock`) && rejection.includes(`${codeHash.slice(2)}.html#${code} `);
    });
    return rejection;
  };
  const paymentRejection = await rejectOrder({ ...unsigned, outputs: unsigned.outputs.map((output, index) =>
    index === 1 ? { ...output, lock: taker } : output) }, 11, 1);
  const capacityRejection = await rejectOrder({ ...unsigned, outputs: unsigned.outputs.map((output, index) => {
    const delta = index === 0 ? -1n : index === unsigned.outputs.length - 1 ? 1n : 0n;
    return { ...output, capacity: hex(BigInt(output.capacity) + delta) };
  }) }, 12);
  const inflated = unsigned.outputsData.map((data, index) => index === 2 ? hx(le(askFill.quantity + 1n, 16)) : data);
  const assetRejection = await rejectOrder({ ...unsigned, outputsData: inflated }, 9);
  const unauthorized = unsigned.witnesses.map((witness, index) => index === 0
    ? ccc.WitnessArgs.from({ lock: `0x01${hx(le(BigInt(build.walletIndex), 4)).slice(2)}` +
      (compact ? ask.cells[0].opening.slice(2) : "") }).toHex() : witness);
  const cancellationRejection = await rejectOrder({ ...unsigned, witnesses: unauthorized }, 3);
  let openingRejection;
  if (compact) {
    const first = ccc.WitnessArgs.fromBytes(ccc.bytesFrom(unsigned.witnesses[0]));
    const opening = Buffer.from(b(first.lock));
    opening[27] ^= 1;
    const witnesses = [ccc.WitnessArgs.from({ ...first, lock: hx(opening) }).toHex(), ...unsigned.witnesses.slice(1)];
    openingRejection = await rejectOrder({ ...unsigned, witnesses }, 14);
  }
  assert.throws(() => buildFundedSweep({ ...params, owner: taker, wallet: issuedCells.slice(0, 3),
    fills: [{ ...askFill, quantity: 0n }] }), /quantity/);
  let swept, persistentReservation = false;
  if (orderTakerSigner) {
    using db = new DatabaseSync(orderReservationPath);
    const store = fixedTradeReservations(db);
    const context = { owner: taker, genesis: genesisHash, feeRate };
    const review = reserveFundedOrderReview(store, build, context);
    assert.throws(() => reserveFundedOrderReview(store, build, context), /reserved/);
    const approved = nativeTx(await review.sign(orderTakerSigner));
    review.markSubmitted();
    assert.throws(() => review.releaseUnsigned(), /canonical reconciliation/);
    {
      using reopened = new DatabaseSync(orderReservationPath);
      const durable = fixedTradeReservations(reopened);
      const scope = { genesis: genesisHash, owner: ccc.Script.from(taker).hash() };
      assert.equal(durable.points(scope).size, 3);
      assert.equal(await durable.reconcile(review.handle, rpc), false);
      swept = await measure(build, keys[2], approved);
      assert.equal(await durable.reconcile(review.handle, rpc), true);
      assert.equal(durable.points(scope).size, 0);
    }
    persistentReservation = true;
  } else swept = await measure(build, keys[2]);
  const makerCapacity = ask.cells[0].capacity + bid.cells[0].capacity + bid.cells.at(-1).capacity;
  assert.equal(swept.cells[0].capacity, ask.cells[0].capacity + build.quotes[0].gross);
  assert.equal(build.quotes[0].sponsoredCapacity + build.quotes[1].sponsoredCapacity, 0n);
  await restart();
  const scope = { codeHash, genesis: genesisHash };
  const beforeRecovery = performance.now();
  const askRecovered = await recoverFundedOrder(rpc, { ...scope, root: ask.cells[0].outPoint, type: brantToken.type });
  const bidRecovered = await recoverFundedOrder(rpc, { ...scope, root: bid.cells[0].outPoint, type });
  const recoveryMilliseconds = performance.now() - beforeRecovery;
  assert.equal(askRecovered.state, "live");
  assert.equal(bidRecovered.state, "filled");
  const makerReceipt = bidRecovered.fills[0].payment;
  assert(makerReceipt);
  assert.deepEqual(makerReceipt.outPoint, swept.cells[1].outPoint);
  assert.equal(askRecovered.fills[0].gross, build.quotes[0].gross);
  assert.deepEqual(askRecovered.latest.outPoint, swept.cells[0].outPoint);
  const depth = await discoverFundedDepth(rpc, { ...scope, type: brantToken.type, side: "ask", compact });
  assert.equal(depth.entries.length, 1);
  assert.deepEqual(depth.entries[0].cell.outPoint, swept.cells[0].outPoint);
  const exit = buildFundedExit({ ...params, owner: wallet, wallet: [bid.cells.at(-1)],
    recover: [askRecovered.latest, makerReceipt] });
  const cancelled = await measure(exit, walletKey);
  assert.equal(cancelled.cells.reduce((sum, cell) => sum + cell.capacity, 0n), makerCapacity - bid.cells[0].capacity +
    build.quotes[0].gross + makerReceipt.capacity - fee);
  await indexerReady();
  const closed = await recoverFundedOrder(rpc, { ...scope, root: ask.cells[0].outPoint, type: brantToken.type });
  assert.equal(closed.state, "cancelled");

  const seed = issuedCells[4];
  const independentFunding = { ...split, inputs: [{ previousOutput: seed.outPoint, since: "0x0" }],
    outputs: [wallet, wallet, taker, taker, issuer].map((lock, index) => ({ lock,
      capacity: hex(index === 4 ? seed.capacity - 1600n * UNIT - fee : 400n * UNIT) })),
    outputsData: Array(5).fill("0x") };
  const funded = await commit(sign(independentFunding, 0, 1, keys[1]));
  const fragments = independentFunding.outputs.map((output, index) => committedCell(funded, output, index, "0x"));
  const isAsset = (cell, asset) => cell.type && U.scriptToHash(cell.type) === U.scriptToHash(asset) &&
    U.scriptToHash(cell.lock) === U.scriptToHash(taker);
  const quarter = 10n ** 17n;
  const brantOwned = cancelled.cells.find(cell => cell.type && U.scriptToHash(cell.type) === U.scriptToHash(brantToken.type));
  const takerExternal = swept.cells.find(cell => isAsset(cell, type));
  assert(brantOwned && takerExternal);
  const independentBid = await measure(buildFundedOrder({ ...params, owner: wallet, wallet: [fragments[0]],
    type, side: "bid", quantity: 2n * quarter, quote: 15n * UNIT + 1n }), walletKey);
  const independentAsk = await measure(buildFundedOrder({ ...params, owner: wallet, wallet: [brantOwned, fragments[1]],
    type: brantToken.type, side: "ask", quantity: quarter, quote: 15n * UNIT + 1n }), walletKey);
  const independent = [buildFundedSweep({ ...params, owner: taker, wallet: [takerExternal, fragments[2]],
    fills: [{ cell: independentBid.cells[0], type, quantity: quarter }] }),
  buildFundedSweep({ ...params, owner: taker, wallet: [fragments[3]],
    fills: [{ cell: independentAsk.cells[0], type: brantToken.type, quantity: quarter }] })];
  const attempts = await Promise.all(independent.map(build => signed(build, keys[2])));
  assert.equal(new Set(attempts.flatMap(tx => tx.inputs.map(input => JSON.stringify(input.previousOutput)))).size,
    attempts.reduce((sum, tx) => sum + tx.inputs.length, 0));
  const estimated = await Promise.all(attempts.map(tx => rpc("estimate_cycles", [snake(tx)])));
  const start = performance.now();
  const submitted = await Promise.all(attempts.map(tx => rpc("send_transaction", [snake(tx), "passthrough"])));
  let concurrentReceipts;
  for (let index = 0; index < 50; index++) {
    const receipts = await Promise.all(submitted.map(hash => rpc("get_transaction", [hash])));
    if (receipts.every(receipt => receipt?.tx_status.status === "committed")) {
      concurrentReceipts = receipts;
      break;
    }
    await rpc("generate_block");
  }
  assert(concurrentReceipts, "Disjoint orders did not both settle");
  for (const { tx_status } of concurrentReceipts) {
    assert.equal(await rpc("get_block_hash", [tx_status.block_number]), tx_status.block_hash);
  }
  const concurrent = { submitted, receipts: concurrentReceipts, estimated, elapsedMilliseconds: performance.now() - start,
    sponsoredCapacity: independent.map(build => build.quotes[0].sponsoredCapacity),
    sameBlock: concurrentReceipts[0].tx_status.block_hash === concurrentReceipts[1].tx_status.block_hash };
  await indexerReady();
  const partialBid = await recoverFundedOrder(rpc, { ...scope, root: independentBid.cells[0].outPoint, type });
  assert.equal(partialBid.state, "live");
  assert.equal(partialBid.latest.data, hx(le(quarter, 16)));
  assert.equal(partialBid.fills[0].retainedTokens, quarter);
  assert.equal(partialBid.fills[0].gross, 750_000_000n);
  const partialExit = await measure(buildFundedExit({ ...params, owner: wallet, wallet: [independentBid.cells.at(-1)],
    recover: [partialBid.latest] }), walletKey);
  assert.equal(partialExit.cells.find(cell => cell.type)?.data, hx(le(quarter, 16)));

  // Race an independently funded taker's fill against the maker's cancellation.
  const newBid = await measure(buildFundedOrder({ ...params, owner: wallet, wallet: [cancelled.cells.at(-1)],
    type, side: "bid", quantity: bidQuantity, quote: 17n * UNIT }), walletKey);
  const claimFunds = newBid.cells.at(-1);
  const raceCancel = buildFundedExit({ ...params, owner: wallet, wallet: [claimFunds], recover: [newBid.cells[0]] });
  const extTx = attempts[0];
  const extNewCells = extTx.outputs.map((output, index) => committedCell({ txHash: submitted[0] }, output, index, extTx.outputsData[index]));
  const extBalance = extNewCells.find(cell => isAsset(cell, type));
  assert(extBalance);
  const raceFill = buildFundedSweep({ ...params, owner: taker, wallet: [extBalance, swept.cells.at(-1)],
    fills: [{ cell: newBid.cells[0], type, quantity: bidQuantity }] });
  const raceAttempts = [raceCancel, raceFill];
  {
    using reservationDb = new DatabaseSync(orderReservationPath);
    const store = fixedTradeReservations(reservationDb);
    const reviews = raceAttempts.map((attempt, index) => reserveFundedOrderReview(store, attempt,
      { owner: index === 0 ? wallet : taker, genesis: genesisHash, feeRate }));
    const raceHandles = reviews.map(review => review.handle);
    const signedCancel = nativeTx(await reviews[0].sign(makerSigner));
    const signedFill = orderTakerSigner ? nativeTx(await reviews[1].sign(orderTakerSigner)) : await signed(raceFill, keys[2]);
    for (const review of reviews) review.markSubmitted();
    const race = await settleCompetingTrades(signedCancel, signedFill);
    assert.equal(race.receipts.filter(record => record?.tx_status.status === "committed").length, 1);
    const loser = 1 - race.winner, winner = race.hashes[race.winner];
    await restart();
    using reopened = new DatabaseSync(orderReservationPath);
    const durable = fixedTradeReservations(reopened);
    const walletInputs = raceAttempts[loser].inputs.slice(raceAttempts[loser].walletIndex);
    assert.equal(durable.points(raceHandles[loser]).size, walletInputs.length);
    assert.equal(await durable.reconcile(raceHandles[loser], rpc), false);
    assert.equal(await durable.reconcileCompetingSpend(raceHandles[loser], issued.txHash, rpc), false);
    const staleView = (method, params) => method === "get_block_hash" && params[0] !== "0x0" ? Promise.resolve(null) : rpc(method, params);
    assert.equal(await durable.reconcileCompetingSpend(raceHandles[loser], winner, staleView), false);
    assert.equal(await durable.reconcileObservedConflict(raceHandles[loser], rpc), true);
    assert.equal(await durable.reconcile(raceHandles[race.winner], rpc), true);
    assert.equal(durable.points(raceHandles[loser]).size, 0);
    const statuses = await Promise.all(walletInputs.map(cell => rpc("get_live_cell", [snake(cell.outPoint), true])));
    assert(statuses.every(result => result.status === "live"));
    return { issued, ask, bid, swept, cancelled, partialExit, newBid, race, concurrent, paymentRejection, capacityRejection,
      assetRejection, cancellationRejection, openingRejection, recoveryMilliseconds,
      compact, takerProfile: orderTakerSigner?.signType === ccc.SignerSignType.JoyId ? "JoyID" : orderTakerSigner ? "OmniLock" : "secp256k1",
      persistentReservation, competingSpendReconciled: true, releasedWalletInputs: walletInputs.length, depth: depth.entries.length,
      askQuantity, bidQuantity, fill: build.quotes.map(quote => ({ gross: quote.gross, deposit: quote.deposit,
        sponsoredCapacity: quote.sponsoredCapacity, retainedCapacity: quote.retainedCapacity,
        retainedTokens: quote.retainedTokens, quantity: quote.quantity })) };
  }
}
