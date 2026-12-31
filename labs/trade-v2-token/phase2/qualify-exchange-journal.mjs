import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { exchangePointKey, pendingExchangeSpends, selectExchangeCollectors } from "../../../apps/trade-testnet/lib/v2-engine/exchange-collectors.ts";
import { exchangeReviewJournal } from "../../../apps/trade-testnet/lib/v2-engine/exchange-review-journal.ts";
import { prepareExchangeSweep } from "../../../apps/trade-testnet/lib/v2-engine/exchange-sweep.ts";
import { signFundedOrderReview } from "../../../apps/trade-testnet/lib/v2-engine/funded-order-review.ts";
import { discoverFundedDepth } from "../../../apps/trade-testnet/lib/v2-engine/funded-order-recovery.ts";
import { discoverMakerVaultDepth } from "../../../apps/trade-testnet/lib/v2-engine/maker-vault.ts";

const require = createRequire(new URL("../../../apps/trade-testnet/package.json", import.meta.url));
const { ccc } = require("@ckb-ccc/core");
const { cccA } = require("@ckb-ccc/core/advanced");
const toRaw = tx => cccA.JsonRpcTransformers.transactionFrom(ccc.Transaction.from(tx));

export async function qualifyExchangeJournal({ exchange, rpc, indexerReady, paid, partial, signature, joy, type, registration, published, feeRate }) {
  const { manifest, path } = exchange;
  const { genesis } = manifest;
  await indexerReady();
  const depth = await discoverFundedDepth(rpc, { genesis, codeHash: manifest.codes.standaloneFee.codeHash,
    type, side: "ask", compact: true });
  assert.equal(depth.entries.filter(entry => entry.cell).length, 3);
  assert(depth.cursor);
  assert.equal((await discoverFundedDepth(rpc, { genesis, codeHash: manifest.codes.standaloneFee.codeHash,
    type, side: "ask", compact: true, cursor: depth.cursor })).entries.length, 0);

  const charges = [{ payer: 0, grossBefore: 0n, grossAfter: 1667n }];
  const referral = registration.dep.outPoint;
  const primary = await selectExchangeCollectors(rpc, manifest, { charges, referral });
  assert.equal(primary.fees.community, 1n);
  const rotated = await selectExchangeCollectors(rpc, manifest, { charges, referral,
    blocked: new Set([exchangePointKey(primary.shards[1])]) });
  assert.equal(rotated.fees.community, 1n);
  assert.notDeepEqual(rotated.shards[1], primary.shards[1]);
  const fallback = await selectExchangeCollectors(rpc, manifest, { charges, referral,
    blocked: new Set([primary.shards[1], rotated.shards[1]].map(exchangePointKey)) });
  assert.deepEqual(fallback.fees, { total: 5n, platform: 5n, community: 0n });
  assert.match(fallback.disclosure, /busy or unavailable/);

  const { owner, signer, witnessBytes } = joy.taker;
  const db = new DatabaseSync(path);
  const journal = exchangeReviewJournal(db, rpc, genesis);
  const winning = journal.reserve(paid, owner, feeRate);
  const losingTx = partial.tx.clone();
  const change = losingTx.outputs.findLast(output => output.lock.eq(owner) && !output.type);
  change.capacity -= 1n;
  const losingDraft = { ...partial, tx: losingTx, fee: partial.fee + 1n };
  const losingSigned = await signFundedOrderReview(signer, losingDraft, { owner, genesis, feeRate });
  const losing = journal.reserve(losingDraft, owner, feeRate);
  const order = published.cells[0];
  const review = await prepareExchangeSweep(rpc, manifest, journal, { book: "standaloneFee", owner, type: ccc.Script.from(type),
    side: "ask", joyWitnessBytes: witnessBytes, referral,
    fills: [{ root: order.outPoint, outPoint: order.outPoint, positions: [{ position: 0, quantity: 8n }] }] });
  assert.equal(review.gross, 1667n);
  assert.equal(review.fees.community, 1n);
  assert.equal(review.sponsoredCapacity, 0n);
  const reviewedTx = ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(review.transaction));
  const walletInputs = review.inputs.length - review.walletIndex;
  assert.equal(walletInputs, 3);
  const approved = await signFundedOrderReview(signer, { tx: reviewedTx, inputs: review.inputs, walletIndex: review.walletIndex,
    fee: BigInt(review.fee) }, { owner, genesis, feeRate });
  const estimate = await rpc("estimate_cycles", [toRaw(approved)]);
  assert.equal(approved.estimateFee(feeRate), BigInt(review.fee));
  assert.equal(journal.release(review.id).state, "released");
  assert.equal(journal.walletPoints(owner.hash()).size, 2);
  db.close();

  const beforeRestart = new DatabaseSync(path);
  const offline = exchangeReviewJournal(beforeRestart, (method, params) => {
    if (method === "send_transaction") throw Error("Simulated process loss after persisting approval");
    return rpc(method, params);
  }, genesis);
  const losingPending = await offline.submit(losing.id, toRaw(losingSigned));
  assert.equal(losingPending.state, "submitted");
  const winningPending = await offline.submit(winning.id, toRaw(signature));
  assert.equal(winningPending.state, "submitted");
  beforeRestart.close();

  const restarted = new DatabaseSync(path);
  const resumed = exchangeReviewJournal(restarted, rpc, genesis);
  // Resend the stored winning approval before the external spend of the other order.
  assert.equal((await resumed.submit(winning.id)).state, "submitted");
  const pending = await rpc("get_transaction", [winning.txHash, "0x1"]);
  assert(["pending", "proposed"].includes(pending.tx_status.status));
  const spentShards = paid.inputs.filter(cell => ccc.Script.from(cell.lock).codeHash === manifest.codes.collector.codeHash)
    .map(cell => exchangePointKey(cell.outPoint));
  const pendingSpends = await pendingExchangeSpends(rpc);
  assert(spentShards.every(key => pendingSpends.has(key)));
  const poolRotation = await selectExchangeCollectors(rpc, manifest, { charges, referral });
  assert.equal(poolRotation.fees.community, 1n);
  assert(poolRotation.shards.every(shard => !spentShards.includes(exchangePointKey(shard))));
  restarted.close();

  return {
    winning: winning.txHash,
    async finish() {
      const finalDb = new DatabaseSync(path);
      try {
        const final = exchangeReviewJournal(finalDb, rpc, genesis);
        const outcomes = await final.recover(owner.hash());
        assert.equal(outcomes.find(entry => entry.id === winning.id)?.state, "confirmed");
        assert.equal(outcomes.find(entry => entry.id === losing.id)?.receipt, partial.tx.hash());
        assert.equal(outcomes.find(entry => entry.id === losing.id)?.state, "competing-spend");
        assert.equal(final.walletPoints(owner.hash()).size, 0);
        return { outcomes, review, walletInputs, estimatedCycles: estimate.cycles,
          signedBytes: approved.toBytes().length, rotated: rotated.shards, poolRotation: poolRotation.shards, fallback: fallback.fees };
      } finally { finalDb.close(); }
    },
  };
}

export async function qualifyExchangeVaultDepth(rpc, manifest, type, live, root) {
  const page = await discoverMakerVaultDepth(rpc, { genesis: manifest.genesis, codeHash: manifest.codes.vaultFee.codeHash,
    type, side: "ask", quantity: 4n, collectorFees: true });
  const entry = page.entries.find(item => item.outPoint?.txHash === live.cell.outPoint.txHash);
  assert(entry, JSON.stringify(page, (_, value) => typeof value === "bigint" ? value.toString() : value));
  assert.deepEqual(entry.root, root);
  assert.deepEqual(entry.fundedBook, { capacity: 0n, tokens: 4n });
  assert.equal(entry.levels[0].gross, 1667n);
  assert.equal(entry.levels[0].quantity, 4n);
  return entry;
}
