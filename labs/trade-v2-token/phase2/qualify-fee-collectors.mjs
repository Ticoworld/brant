import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { buildFundedOrders, buildFundedSweep, buildFundedExit, fundedOccupiedCapacity } from "../../../apps/trade-testnet/lib/v2-engine/funded-orders.ts";
import { recoverFundedOrder } from "../../../apps/trade-testnet/lib/v2-engine/funded-order-recovery.ts";
import { attachCollectorFees, buildCollectorWithdrawal, buildCollectorLaunchTrade, collectorLock, discoverFeeCollectors } from "../../../apps/trade-testnet/lib/v2-engine/fee-collector.ts";
import { buildVaultPublication, buildVaultSweep, buildVaultExit, recoverMakerVault } from "../../../apps/trade-testnet/lib/v2-engine/maker-vault.ts";
import { buildFixedMarketLaunch, buildFixedCustodyWithdrawal } from "../../../apps/trade-testnet/lib/v2-engine/fixed-market-transaction.ts";
import { recoverFixedMarket } from "../../../apps/trade-testnet/lib/v2-engine/fixed-market-recovery.ts";
import { signFundedOrderReview } from "../../../apps/trade-testnet/lib/v2-engine/funded-order-review.ts";
import { raw } from "./qualify-maker-vault.mjs";
import { qualifyExchangeJournal, qualifyExchangeVaultDepth } from "./qualify-exchange-journal.mjs";
import { selectExchangeCollectors } from "../../../apps/trade-testnet/lib/v2-engine/exchange-collectors.ts";

const require = createRequire(import.meta.url);
const { U, b, hash, hex, hx, keys, le, locks, snake, UNIT } = require("../../rebuild/native/src/lib.cjs");
const { ccc } = require("../../rebuild/native/node_modules/@ckb-ccc/core");
const { Wallet } = createRequire(require.resolve("../../rebuild/native/node_modules/@ckb-ccc/core"))("ethers");
const signGroup = require("../../rebuild/native/node_modules/@nervosnetwork/ckb-sdk-core/lib/signWitnessGroup.js").default;

export async function qualifyFeeCollectors({ funding, code, token, secp, genesis, registration, rpc, commit, indexerReady, launch, smtTool,
  rpcAddress, omni, joy, exchange }) {
  const fee = 10_000n;
  const takerKey = hx(randomBytes(32));
  let takerSigner;
  if (omni && !joy) {
    const evm = Wallet.createRandom();
    class FixtureClient extends ccc.ClientPublicTestnet {
      async getKnownScript(script) {
        if (script === ccc.KnownScript.OmniLock) return { ...omni.script,
          cellDeps: [secp, omni.dep].map(dep => ({ cellDep: ccc.CellDep.from(dep) })) };
        return super.getKnownScript(script);
      }
    }
    class FixtureSigner extends ccc.SignerEvm {
      async isConnected() { return true; }
      async getEvmAccount() { return evm.address.toLowerCase(); }
      async signMessageRaw(message) { return evm.signMessage(message); }
    }
    takerSigner = new FixtureSigner(new FixtureClient({ url: rpcAddress, fallbacks: [] }));
  }
  const taker = joy?.taker.owner ?? (takerSigner ? (await takerSigner.getRecommendedAddressObj()).script :
    { ...locks[0], args: `0x${U.blake160(U.privateKeyToPublicKey(takerKey), "hex")}` });
  const [platform, issuer, communityFixtureLock] = locks;
  const maker = joy?.maker.owner ?? issuer;
  const community = joy?.community.owner ?? communityFixtureLock;
  const type = { ...token.script, args: U.scriptToHash(issuer) };
  const platformOwner = U.scriptToHash(platform);
  const collectorCode = code.collector.script.codeHash;
  const joyDeps = joy?.taker.deps ?? [];
  const fundingDeps = [secp, token.dep, ...(omni && !joy ? [omni.dep] : []), ...joyDeps];
  const collectorDeps = [secp, code.collector.dep, ...joyDeps];
  const orderParams = { codeHash: code.order.script.codeHash, deps: [...fundingDeps, code.order.dep, code.collector.dep], fee, compact: true };
  const vaultParams = { codeHash: code.vault.script.codeHash, type, deps: [...fundingDeps, code.vault.dep, code.collector.dep], fee };
  const policy = { codeHash: collectorCode, platformOwner, rate: 30n, communityShare: 2000n, owner: taker };
  function sign(tx, first, key) {
    const witness = ccc.Transaction.from(tx).getWitnessArgs(first);
    const group = [{ lock: "", inputType: witness?.inputType ?? "", outputType: witness?.outputType ?? "" }, ...tx.witnesses.slice(first + 1)];
    const signature = signGroup(key, U.rawTransactionToHash(tx), group)[0];
    return { ...tx, witnesses: tx.witnesses.map((value, index) => index === first ? signature : value) };
  }
  const feeRate = BigInt((await rpc("tx_pool_info")).min_fee_rate);
  const joyByKey = joy ? new Map([[takerKey, joy.taker], [keys[1], joy.maker], [keys[2], joy.community]]) : new Map();
  const joyReviews = [];
  let subKeyRejected = false;
  async function signed(build, key, tx = raw(build.tx)) {
    const fixture = joyByKey.get(key);
    const signer = fixture?.signer ?? (key === takerKey ? takerSigner : undefined);
    if (!signer) return sign(tx, build.walletIndex, key);

    const draft = ccc.Transaction.from(tx);
    const { walletIndex } = build;
    const reviewed = { ...build, tx: draft, fee };
    const context = { owner: fixture?.owner ?? taker, genesis, feeRate };
    if (!fixture) return raw(await signFundedOrderReview(signer, reviewed, context));

    const original = draft.getWitnessArgs(walletIndex);
    draft.setWitnessArgsAt(walletIndex, ccc.WitnessArgs.from({ ...original, lock: "0x" + "00".repeat(fixture.witnessBytes) }));
    const minimumFee = draft.estimateFee(feeRate);
    assert(fee >= minimumFee, "Reviewed fee does not cover the exact JoyID witness");
    if (!subKeyRejected) {
      const identity = JSON.parse(await signer.getIdentity());
      const subKey = { ...signer, getIdentity: async () => JSON.stringify({ ...identity, keyType: "sub_key" }),
        signOnlyTransaction: () => assert.fail("SubKey reached wallet approval") };
      await assert.rejects(signFundedOrderReview(subKey, reviewed, context), /JoyID main key differs from review/);
      subKeyRejected = true;
    }
    const approved = await signFundedOrderReview(signer, reviewed, context);
    assert.equal(ccc.bytesFrom(approved.getWitnessArgs(walletIndex).lock).length, fixture.witnessBytes);
    assert.equal(approved.toBytes().length, draft.toBytes().length);
    assert.equal(approved.estimateFee(feeRate), minimumFee);
    assert.equal(approved.witnesses.length, draft.witnesses.length);
    for (const [index, witness] of draft.witnesses.entries()) {
      if (index !== walletIndex) assert.equal(approved.witnesses[index], witness, `Witness shifted at index ${index}`);
    }
    joyReviews.push({ txHash: approved.hash(), owner: fixture.owner.hash(), walletIndex, inputCount: draft.inputs.length,
      extraWitnesses: draft.witnesses.length - draft.inputs.length, witnessBytes: fixture.witnessBytes, minimumFee, fee });
    return raw(approved);
  }
  const cellsOf = (tx, point, openings = []) => tx.outputs.map((output, index) => ({ ...output,
    data: tx.outputsData[index], capacity: BigInt(output.capacity), opening: openings[index], outPoint: { txHash: point, index: hex(index) } }));
  async function settle(build, key) {
    const tx = await signed(build, key), receipt = await commit(tx);
    return result(build, tx, receipt);
  }
  function result(build, tx, receipt) {
    const cells = cellsOf(tx, receipt.txHash, build.openings);
    assert.equal(build.inputs.reduce((sum, cell) => sum + cell.capacity, 0n) - cells.reduce((sum, cell) => sum + cell.capacity, 0n), fee);
    return { receipt, cells, bytes: ccc.Transaction.from(tx).toBytes().length, fee };
  }
  function plain(lock, capacity) { return { lock, capacity: hex(capacity) }; }
  function tx(input, deps, outputs, outputsData = outputs.map(() => "0x")) {
    return { version: "0x0", cellDeps: deps, headerDeps: [], inputs: [{ previousOutput: input.outPoint, since: "0x0" }],
      outputs, outputsData, witnesses: ["0x"] };
  }
  const mintedAmount = hx(le(50n, 16));
  const tokenCapacity = fundedOccupiedCapacity(maker, type, mintedAmount);
  const fragments = exchange ? Array.from({ length: 3 }, () => plain(taker, 80n * UNIT)) : [];
  const split = tx(funding, fundingDeps, [{ ...plain(maker, tokenCapacity), type }, plain(maker, 900n * UNIT),
    plain(taker, 900n * UNIT), plain(taker, 900n * UNIT), plain(platform, 500n * UNIT), plain(community, 500n * UNIT),
    ...fragments, plain(maker, funding.capacity - tokenCapacity - (3700n + 80n * BigInt(fragments.length)) * UNIT - fee)],
  [mintedAmount, ...Array.from({ length: 6 + fragments.length }, () => "0x")]);
  const splitReceipt = await commit(sign(split, 0, keys[1]));
  const funded = cellsOf(split, splitReceipt.txHash);
  const issued = [];
  for (const [recipient, fund, key] of [[platform, funded[4], keys[0]], [community, funded[5], keys[2]]]) {
    const beneficiary = U.scriptToHash(recipient);
    const shells = [0, 1].map(index => collectorLock(collectorCode, beneficiary, hash(Buffer.concat([b(fund.outPoint.txHash), le(fund.outPoint.index, 4), le(index, 4)]))));
    const floor = fundedOccupiedCapacity(shells[0]);
    const publication = tx(fund, [secp, ...joyDeps], [...shells.map(lock => plain(lock, floor)), plain(recipient, fund.capacity - 2n * floor - fee)]);
    issued.push({ ...await settle({ tx: ccc.Transaction.from(publication), inputs: [fund], walletIndex: 0 }, key), floor });
  }
  const [platformAccount, communityAccount] = issued;
  const orderTerms = { type, side: "ask", quantity: 8n, quote: 1667n };
  const published = await settle(buildFundedOrders({ ...orderParams, owner: maker, wallet: funded.slice(0, 2),
    orders: [orderTerms, orderTerms, { ...orderTerms, quote: 3334n }] }), keys[1]);
  const draft = buildFundedSweep({ ...orderParams, owner: taker, wallet: [funded[2]],
    fills: published.cells.slice(0, 2).map(cell => ({ cell, type, quantity: 8n })) });
  assert(draft.quotes.every(quote => quote.sponsoredCapacity === 0n));
  const referred = (payer, grossAfter, shard = 0) => ({ payer, grossBefore: 0n, grossAfter,
    platform: platformAccount.cells[shard], community: communityAccount.cells[shard], registration });
  const paid = attachCollectorFees(draft, { ...policy, engine: "order", charges: [referred(0, 1667n), referred(1, 1667n)] });
  assert.equal(paid.fees, 10n);
  const withoutFee = await rpc("estimate_cycles", [snake(await signed(draft, takerKey))]).then(() => "accepted", error => error.message);
  assert(withoutFee.includes(`${orderParams.codeHash.slice(2)}.html#14`));
  const tampered = raw(paid.tx);
  const witness = ccc.WitnessArgs.fromBytes(ccc.bytesFrom(tampered.witnesses[0]));
  const wrong = Buffer.from(b(witness.lock));
  wrong[wrong.length - 1] ^= 1;
  tampered.witnesses[0] = ccc.WitnessArgs.from({ ...witness, lock: hx(wrong) }).toHex();
  await assert.rejects(rpc("estimate_cycles", [snake(await signed(paid, takerKey, tampered))]), error => error.message.includes(`${orderParams.codeHash.slice(2)}.html#15`));
  const shave = raw(paid.tx);
  const change = shave.outputs.length - 3, credit = shave.outputs.length - 2;
  shave.outputs[change].capacity = hex(BigInt(shave.outputs[change].capacity) + 1n);
  shave.outputs[credit].capacity = hex(BigInt(shave.outputs[credit].capacity) - 1n);
  const underpaid = await rpc("estimate_cycles", [snake(await signed(paid, takerKey, shave))]).then(() => "accepted", error => error.message);
  assert(underpaid.includes(`${collectorCode.slice(2)}.html#53`), underpaid);
  const replay = raw(paid.tx);
  const platformIndex = draft.walletIndex;
  const table = ccc.WitnessArgs.fromBytes(ccc.bytesFrom(replay.witnesses[platformIndex]));
  const record = table.lock.slice(12, 38);
  replay.witnesses[platformIndex] = ccc.WitnessArgs.from({ ...table, lock: table.lock.slice(0, 38) + record + table.lock.slice(38) }).toHex();
  const duplicated = await rpc("estimate_cycles", [snake(await signed(paid, takerKey, replay))]).then(() => "accepted", error => error.message);
  assert(duplicated.includes(`${collectorCode.slice(2)}.html#52`), duplicated);
  const partialDraft = buildFundedSweep({ ...orderParams, owner: taker, wallet: [funded[3]],
    fills: [{ cell: published.cells[2], type, quantity: 4n }] });
  const partialPaid = attachCollectorFees(partialDraft, { ...policy, engine: "order", charges: [referred(0, 1667n, 1)] });
  const layouts = [paid, partialPaid], txs = await Promise.all(layouts.map(build => signed(build, takerKey)));
  const cycleEstimates = await Promise.all(txs.map(tx => rpc("estimate_cycles", [snake(tx)])));
  const exchangeRun = exchange ? await qualifyExchangeJournal({ exchange, rpc, indexerReady, paid, partial: partialPaid,
    signature: txs[0], joy, type, registration, published, feeRate }) : undefined;
  const txHashes = exchangeRun ? [exchangeRun.winning, await rpc("send_transaction", [snake(txs[1]), "passthrough"])] :
    await Promise.all(txs.map(tx => rpc("send_transaction", [snake(tx), "passthrough"])));
  let settled;
  for (let attempt = 0; attempt < 50; attempt++) {
    const records = await Promise.all(txHashes.map(txHash => rpc("get_transaction", [txHash])));
    if (records.every(receipt => receipt?.tx_status.status === "committed")) { settled = records; break; }
    await rpc("generate_block");
  }
  assert(settled, "Fee shard fills did not settle");
  for (const { tx_status } of settled) assert.equal(await rpc("get_block_hash", [tx_status.block_number]), tx_status.block_hash);
  const sameBlock = settled[0].tx_status.block_hash === settled[1].tx_status.block_hash;
  const [filled, partial] = layouts.map((layout, index) => result(layout, txs[index],
    { txHash: txHashes[index], cycles: cycleEstimates[index].cycles, receipt: settled[index] }));
  assert.equal(filled.cells.at(-2).capacity, platformAccount.floor + 8n);
  assert.equal(filled.cells.at(-1).capacity, communityAccount.floor + 2n);
  assert.equal(partial.cells.at(-1).capacity, communityAccount.floor + 1n);
  await indexerReady();
  const exchangeJournal = exchangeRun ? await exchangeRun.finish() : undefined;
  const scope = { codeHash: orderParams.codeHash, genesis, type };
  const [firstOrder, secondOrder, partialOrder] = await Promise.all(published.cells.slice(0, 3).map(cell =>
    recoverFundedOrder(rpc, { ...scope, root: cell.outPoint })));
  assert.equal(firstOrder.state, "filled");
  assert.equal(secondOrder.state, "filled");
  assert.equal(partialOrder.state, "live");

  const makerChange = published.cells.at(-1);
  const vaultPublication = buildVaultPublication({ ...vaultParams, owner: maker,
    wallet: [published.cells.at(-2), makerChange], levels: [{ side: "ask", total: 8n, remaining: 8n, quote: 3334n }] });
  const vaulted = await settle(vaultPublication, keys[1]);
  const draftVault = buildVaultSweep({ ...vaultParams, owner: taker, wallet: filled.cells.slice(2, -2).filter(cell => !cell.type),
    fills: [{ live: { cell: vaulted.cells[0], book: vaultPublication.book }, quantities: [4n] }] });
  const vaultPaid = attachCollectorFees(draftVault, { ...policy, engine: "vault", charges: [{ payer: 0, grossBefore: 0n, grossAfter: 1667n,
    platform: filled.cells.at(-2) }] });
  assert.equal(vaultPaid.fees, 5n);
  const tradedVault = await settle(vaultPaid, takerKey);
  assert.equal(tradedVault.cells.at(-1).capacity, platformAccount.floor + 13n);
  await indexerReady();
  const vaultScope = { ...vaultParams, genesis, root: vaulted.cells[0].outPoint, collectorFees: true };
  const recoveredPartial = await recoverMakerVault(rpc, vaultScope);
  assert.equal(recoveredPartial.transitions, 1);
  const exchangeVault = exchange ? await qualifyExchangeVaultDepth(rpc, exchange.manifest, type, recoveredPartial, vaultScope.root) : undefined;
  const full = buildVaultSweep({ ...vaultParams, owner: taker, wallet: tradedVault.cells.slice(1, -1),
    fills: [{ live: recoveredPartial, quantities: [4n] }] });
  const vaultFull = await settle(attachCollectorFees(full, { ...policy, engine: "vault", charges: [{ payer: 0,
    grossBefore: 1667n, grossAfter: 3334n, platform: tradedVault.cells.at(-1) }] }), takerKey);
  assert.equal(vaultFull.cells.at(-1).capacity, platformAccount.floor + 18n);
  await indexerReady();
  const recoveredVault = await recoverMakerVault(rpc, vaultScope);
  assert.equal(recoveredVault.transitions, 2);
  assert.equal(recoveredVault.book.levels[0].remaining, 0n);

  const candidates = await discoverFeeCollectors(rpc, { genesis, codeHash: collectorCode, beneficiary: U.scriptToHash(community) });
  const dust = candidates.cells.find(entry => entry.cell.outPoint.txHash === partial.receipt.txHash);
  assert.equal(dust?.capacityAboveFloor, 1n);
  const claim = await settle(buildCollectorWithdrawal({ codeHash: collectorCode, owner: community, fee, deps: collectorDeps,
    collectors: [dust.cell], wallet: [communityAccount.cells.at(-1)] }), keys[2]);
  assert.equal(claim.cells.length, 1);
  assert.equal(claim.cells[0].capacity, communityAccount.cells.at(-1).capacity + communityAccount.floor + 1n - fee);
  let launchFee, withdrawLaunch;
  if (launch) {
    const qty = 10n ** 18n;
    const terms = { supply: qty * 1_000n, linearReserve: 10_000n * UNIT, quadraticReserve: 0n, capacityFloor: 300n * UNIT };
    const launchDeps = [...fundingDeps, launch.market.dep, launch.custody.dep];
    const setup = await buildFixedMarketLaunch({ wallet: [funded.at(-1)], owner: maker, fee, terms, quantity: 0n, genesis,
      deps: [...launchDeps, launch.initializer.dep], codes: { xudt: token.script.codeHash,
        market: launch.market.script.codeHash, custody: launch.custody.script.codeHash, initializer: launch.initializer.script.codeHash },
      prove: () => { throw Error("The fixture starts with no creator purchase"); } });
    const init = await settle({ tx: ccc.Transaction.from(setup.tx), inputs: [funded.at(-1)], walletIndex: 0 }, keys[1]);
    const balance = (amount, revision) => ({ owner_lock_hash: U.scriptToHash(taker), balance: amount.toString(), revision: revision.toString(), active: amount > 0n });
    const prove = (op, owners, updates) => JSON.parse(execFileSync(smtTool, ["proof-phase2", "-"],
      { input: JSON.stringify({ domain: setup.domain, op, owners, updates }) }));
    const deps = [...launchDeps, code.collector.dep];
    const boughtPosition = balance(2n * qty, 1n), soldPosition = balance(qty, 2n);
    const buy = buildCollectorLaunchTrade({ marketCells: init.cells.slice(0, 4), owner: taker, fee, quantity: 2n * qty,
      wallet: [vaultFull.cells.find(cell => !cell.type && ccc.Script.from(cell.lock).eq(taker))], proof: prove(1, [], [boughtPosition]), deps, side: "buy" },
    policy, { platform: vaultFull.cells.at(-1), community: filled.cells.at(-1), registration });
    const bought = await settle(buy, takerKey);
    assert.equal(buy.fees, 6_000_000n);
    assert.equal(bought.cells.at(-1).capacity - filled.cells.at(-1).capacity, 1_200_000n);
    const sell = buildCollectorLaunchTrade({ marketCells: bought.cells.slice(0, 4), owner: taker, fee, quantity: qty,
      wallet: [bought.cells[4]], proof: prove(4, [boughtPosition], [soldPosition]), deps, side: "sell" },
    policy, { platform: bought.cells.at(-2) });
    const sold = await settle(sell, takerKey);
    assert.equal(sell.fees, 3_000_000n);
    assert.equal(sold.cells[0].capacity, terms.capacityFloor + 10n * UNIT);
    launchFee = { init, bought, sold, buyFee: buy.fees, sellFee: sell.fees };
    withdrawLaunch = async () => {
      await indexerReady();
      const state = await recoverFixedMarket(rpc, { genesis, initialization: init.receipt.txHash, collectorFees: true,
        marketCode: launch.market.script.codeHash, custodyCode: launch.custody.script.codeHash, initializerCode: launch.initializer.script.codeHash,
        tokenCode: token.script.codeHash });
      assert.equal(state.positions.find(position => position.owner_lock_hash === U.scriptToHash(taker)).balance, qty.toString());
      const funding = [sold.cells[4]];
      const proof = prove(5, [soldPosition], [balance(0n, 3n)]);
      const withdrawal = buildFixedCustodyWithdrawal({ custodyCells: state.custodyCells, wallet: funding, owner: taker,
        deps: [...fundingDeps, launch.custody.dep], quantity: qty, fee, proof });
      const withdrawn = await settle({ tx: ccc.Transaction.from(withdrawal.tx), inputs: [...state.custodyCells, ...funding], walletIndex: 2, fee }, takerKey);
      assert.equal(withdrawn.cells[2].data, hx(le(qty, 16)));
      return withdrawn;
    };
  }
  return { splitReceipt, issued, published, filled, partial, vaulted, tradedVault, vaultFull, claim, withoutFee, underpaid, duplicated, sameBlock,
    takerProfile: joy ? "JoyID main key" : takerSigner ? "OmniLock" : "secp256k1", launchFee, exchangeJournal, exchangeVault,
    async finish() {
      const remainingCommunity = launchFee ? launchFee.bought.cells.at(-1) : filled.cells.at(-1);
      const remainingPlatform = launchFee ? launchFee.sold.cells.at(-1) : vaultFull.cells.at(-1);
      let retiredFallback;
      if (exchange) {
        await indexerReady();
        const route = await selectExchangeCollectors(rpc, exchange.manifest, { referral: registration.dep.outPoint,
          charges: [{ payer: 0, grossBefore: 1667n, grossAfter: 3334n }] });
        assert.deepEqual(route.fees, { total: 5n, platform: 5n, community: 0n });
        assert.match(route.disclosure, /registration is unavailable/);
        retiredFallback = { fees: route.fees, disclosure: route.disclosure };
      }
      const retry = buildFundedSweep({ ...orderParams, owner: taker, wallet: partial.cells.slice(1, -2),
        fills: [{ cell: partialOrder.latest, type, quantity: 4n }] });
      const referredAfterRevocation = attachCollectorFees(retry, { ...policy, engine: "order", charges: [{ payer: 0, grossBefore: 1667n,
        grossAfter: 3334n, platform: partial.cells.at(-2), community: remainingCommunity, registration }] });
      await assert.rejects(rpc("estimate_cycles", [snake(await signed(referredAfterRevocation, takerKey))]));
      const platformClose = await settle(buildCollectorWithdrawal({ codeHash: collectorCode, owner: platform, fee, deps: collectorDeps,
        collectors: [remainingPlatform, partial.cells.at(-2)], wallet: [platformAccount.cells.at(-1)] }), keys[0]);
      const communityClose = await settle(buildCollectorWithdrawal({ codeHash: collectorCode, owner: community, fee, deps: collectorDeps,
        collectors: [remainingCommunity], wallet: [claim.cells[0]] }), keys[2]);
      const cancel = await settle(buildFundedExit({ ...orderParams, deps: [secp, token.dep, code.order.dep, ...joyDeps], owner: maker,
        wallet: [vaulted.cells.at(-1)], recover: [partialOrder.latest, firstOrder.fills[0].payment, secondOrder.fills[0].payment] }), keys[1]);
      const vaultExit = await settle(buildVaultExit({ ...vaultParams, deps: [secp, token.dep, code.vault.dep, ...joyDeps], owner: maker,
        wallet: [cancel.cells.at(-1)], live: recoveredVault }), keys[1]);
      const launchWithdrawal = withdrawLaunch ? await withdrawLaunch() : undefined;
      if (joy) assert(subKeyRejected && joyReviews.length > 0);
      return { cancel, vaultExit, platformClose, communityClose, launchWithdrawal, retiredFallback,
        joy: joy ? { subKeyRejected, reviews: joyReviews } : undefined };
    } };
}
