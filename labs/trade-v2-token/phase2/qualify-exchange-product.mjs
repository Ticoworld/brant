import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { ExchangeCkbClient } from "../../../apps/trade-testnet/lib/v2-engine/exchange-client.ts";
import { exchangeCatalog } from "../../../apps/trade-testnet/lib/v2-engine/exchange-catalog.ts";
import { exchangeReviewJournal } from "../../../apps/trade-testnet/lib/v2-engine/exchange-review-journal.ts";
import { prepareExchangeOperation, recoverExchangeLaunch } from "../../../apps/trade-testnet/lib/v2-engine/exchange-operations.ts";
import { prepareExchangeSweep } from "../../../apps/trade-testnet/lib/v2-engine/exchange-sweep.ts";
import { signFundedOrderReview } from "../../../apps/trade-testnet/lib/v2-engine/funded-order-review.ts";
import { fundedOccupiedCapacity } from "../../../apps/trade-testnet/lib/v2-engine/funded-orders.ts";
import { raw } from "./qualify-maker-vault.mjs";

const require = createRequire(new URL("../../../apps/trade-testnet/package.json", import.meta.url));
const { ccc } = require("@ckb-ccc/core");
const { cccA } = require("@ckb-ccc/core/advanced");
const legacy = createRequire(import.meta.url);
const { U, locks, keys, hex, hx, le, UNIT } = legacy("../../rebuild/native/src/lib.cjs");
const { Wallet } = createRequire(legacy.resolve("../../rebuild/native/node_modules/@ckb-ccc/core"))("ethers");
const signGroup = legacy("../../rebuild/native/node_modules/@nervosnetwork/ckb-sdk-core/lib/signWitnessGroup.js").default;

export async function createExchangeProductFixtures({ exchange, rpcAddress, funding, secp, token, joy, commit }) {
  const { manifest } = exchange;
  const client = new ExchangeCkbClient(rpcAddress, manifest);
  const fixtureWallet = signer => signer.getRecommendedAddressObj().then(address => ({ signer, owner: address.script }));
  const maker = await fixtureWallet(new ccc.SignerCkbPrivateKey(client, keys[2]));
  const platform = await fixtureWallet(new ccc.SignerCkbPrivateKey(client, keys[0]));
  const evm = Wallet.createRandom();
  class LocalOmniSigner extends ccc.SignerEvm {
    async isConnected() { return true; }
    async getEvmAccount() { return evm.address.toLowerCase(); }
    async signMessageRaw(message) { return evm.signMessage(message); }
  }
  const taker = await fixtureWallet(new LocalOmniSigner(client));
  const community = { ...joy.community, joyWitnessBytes: joy.community.witnessBytes };
  const type = ccc.Script.from({ ...token.script, args: maker.owner.hash() });
  const minted = hx(le(1_000_000_000_000n, 16));
  const tokenCapacity = fundedOccupiedCapacity(maker.owner, type, minted);
  const toPlain = (wallet, capacity) => ({ lock: wallet.owner, capacity: hex(capacity) });
  const walletOutputs = [toPlain(taker, 1200n * UNIT), toPlain(community, 1200n * UNIT), toPlain(platform, 1200n * UNIT)];
  const tx = { version: "0x0", cellDeps: [secp, token.dep], headerDeps: [],
    inputs: [{ previousOutput: funding.outPoint, since: "0x0" }],
    outputs: [{ lock: maker.owner, type, capacity: hex(tokenCapacity) }, ...walletOutputs,
      toPlain(maker, funding.capacity - tokenCapacity - 3600n * UNIT - 10_000n)],
    outputsData: [minted, ...walletOutputs.map(() => "0x"), "0x"], witnesses: ["0x"] };
  assert.equal(maker.owner.hash(), U.scriptToHash(locks[2]));
  tx.witnesses = signGroup(keys[2], U.rawTransactionToHash(tx), [{ lock: "", inputType: "", outputType: "" }]);
  const issuance = await commit(tx);
  return { type, issuance, maker, taker, community, platform };
}

export async function qualifyExchangeProduct(context) {
  const { rpc, exchange, commit, indexerReady, smtTool } = context;
  const { manifest } = exchange;
  const { type, issuance, maker, taker, community, platform } = await createExchangeProductFixtures(context);
  await indexerReady();
  const db = new DatabaseSync(exchange.path);
  const catalog = exchangeCatalog(db, rpc, manifest);
  const journal = exchangeReviewJournal(db, rpc, manifest.genesis);
  const quote = { genesis: manifest.genesis };
  const prove = async data => JSON.parse(execFileSync(smtTool, ["proof-phase2", "-"], { input: JSON.stringify(data) }));
  const point = (txHash, index = "0x0") => ({ txHash, index });
  const results = [];
  try {
    const imported = await catalog.import(point(issuance.txHash), { name: "External", symbol: "EXT", decimals: 8 });
    assert.equal(imported.id, type.hash());
    assert.equal(imported.kind, "xudt");
    const send = async (draft, wallet, action, feeRate, shards, prepare) => {
      const booked = journal.reserve(draft, wallet.owner, feeRate, shards);
      await prepare?.(booked, draft);
      const signed = await signFundedOrderReview(wallet.signer, draft, { ...quote, owner: wallet.owner, feeRate });
      const tx = cccA.JsonRpcTransformers.transactionFrom(signed);
      const cycles = (await rpc("estimate_cycles", [tx])).cycles;
      assert.equal((await journal.submit(booked.id, tx)).state, "submitted");
      for (let i = 0; i < 10; i++) {
        await rpc("generate_block");
        const status = await journal.status(booked.id);
        if (status.state === "confirmed") {
          await indexerReady();
          const result = { action, txHash: status.txHash, cycles, bytes: signed.toBytes().length, fee: draft.fee, draft };
          results.push(result);
          return result;
        }
      }
      assert.fail(`Product operation did not commit: ${action}`);
    };
    const operation = async (wallet, op, prepare) => {
      const plan = await prepareExchangeOperation(rpc, manifest, op, { ...wallet, prove,
        walletBlocked: journal.walletPoints(wallet.owner.hash()), collectorBlocked: journal.busyShards() });
      return { ...await send(plan.review, wallet, op.action, plan.feeRate, plan.shards, prepare), plan };
    };
    await operation(platform, { action: "register", shards: 2 });
    const registered = await operation(community, { action: "register", shards: 2, curated: [imported.id] });
    const referral = point(registered.txHash);
    const initial = await operation(maker, { action: "launch", supply: 10_000_000_000_000n, raise: 10_000_000_000_000n, collectorFees: true },
      async (booked, draft) => {
        assert.equal(booked.state, "reviewed");
        const launchType = draft.tx.outputs[0].type;
        catalog.launch(point(booked.txHash), launchType, { name: "Fractional", symbol: "FRA", decimals: 8 }, true, booked.id);
        assert(!(await catalog.list()).some(entry => entry.id === launchType.hash()));
      });
    assert((await catalog.list()).some(entry => entry.kind === "launch" && entry.source.txHash === initial.txHash));
    const launch = { initialization: initial.txHash, collectorFees: true };
    const buy = await operation(taker, { action: "curveTrade", ...launch, side: "buy", quantity: 20_000_000n, referral });
    assert.equal(buy.plan.fees.community, 12_000n);
    const recovered = await recoverExchangeLaunch(rpc, manifest, launch);
    assert.equal(recovered.positions.find(entry => entry.owner_lock_hash === taker.owner.hash()).balance, "20000000");
    await operation(taker, { action: "withdraw", ...launch, quantity: 10_000_000n });
    const makerBook = { type, book: "vaultFee" };
    const posted = await operation(maker, { action: "post", ...makerBook,
      levels: [{ side: "ask", quantity: 200_000_000n, quote: 400_000_000n }, { side: "ask", quantity: 300_000_000n, quote: 600_000_000n }] });
    const replacement = await operation(maker, { action: "post", ...makerBook, root: point(posted.txHash),
      levels: [{ side: "ask", quantity: 100_000_000n, quote: 300_000_000n }] });
    const fills = [{ root: point(replacement.txHash), outPoint: point(replacement.txHash), positions: [{ position: 0, quantity: 100_000_000n }] }];
    const sweep = await prepareExchangeSweep(rpc, manifest, journal, { ...makerBook, owner: taker.owner, side: "ask", referral, fills });
    const signed = await signFundedOrderReview(taker.signer, { tx: ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(sweep.transaction)),
      inputs: sweep.inputs, fee: BigInt(sweep.fee), walletIndex: sweep.walletIndex }, { ...quote, owner: taker.owner, feeRate: BigInt(sweep.feeRate) });
    const signedRaw = cccA.JsonRpcTransformers.transactionFrom(signed);
    const cycles = (await rpc("estimate_cycles", [signedRaw])).cycles;
    assert.equal((await journal.submit(sweep.id, signedRaw)).state, "submitted");
    for (let i = 0; i < 5; i++) await rpc("generate_block");
    assert.equal((await journal.status(sweep.id)).state, "confirmed");
    await indexerReady();
    catalog.attribute({ txHash: sweep.txHash, beneficiary: community.owner.hash(), market: type.hash(),
      trader: taker.owner.hash(), volume: sweep.gross });
    const data = await catalog.community(undefined, 0, Date.now() + 86_400_000, referral);
    assert(data.markets.find(entry => entry.id === imported.id)?.curated);
    assert.equal(data.activeTraders, 1);
    assert.equal(data.volume, sweep.gross);
    assert(data.claimableFees > buy.plan.fees.community);
    const claim = await operation(community, { action: "claim", shards: data.shards.map(shard => shard.outPoint) });
    assert.equal(claim.plan.collectorClaims, data.claimableFees);
    await operation(maker, { action: "exit", ...makerBook, root: point(replacement.txHash) });
    const standalone = { type, book: "standaloneFee" };
    const ask = await operation(maker, { action: "post", ...standalone, levels: [{ side: "ask", quantity: 1n, quote: 1667n }] });
    const independent = await prepareExchangeOperation(rpc, manifest, { action: "exit", ...standalone, root: point(ask.txHash) },
      { ...maker, walletBlocked: new Set(), collectorBlocked: new Set() });
    const exitTx = await signFundedOrderReview(maker.signer, independent.review, { ...quote, owner: maker.owner, feeRate: independent.feeRate });
    const exit = await commit(raw(exitTx));
    return { issuance: issuance.txHash, referral, results: results.map(({ draft, ...result }) => result),
      sweep: { txHash: sweep.txHash, cycles, bytes: signed.toBytes().length, fee: sweep.fee },
      independent: { txHash: exit.txHash, cycles: exit.cycles, bytes: exitTx.toBytes().length, fee: independent.review.fee },
      community: { volume: data.volume, claimable: data.claimableFees, activeTraders: data.activeTraders } };
  } finally { db.close(); }
}
