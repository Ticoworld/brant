import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fixedCurveReserve } from "../../../apps/trade-testnet/lib/v2-engine/fixed-curve.ts";
import { decodeFixedCustodyState } from "../../../apps/trade-testnet/lib/v2-engine/fixed-custody.ts";
import { buildFixedMarketLaunch, buildFixedMarketTrade, buildFixedCustodyWithdrawal } from "../../../apps/trade-testnet/lib/v2-engine/fixed-market-transaction.ts";

const require = createRequire(import.meta.url);
const { U, b, hx, le, hex, locks, keys, UNIT, fee } = require("../../rebuild/native/src/lib.cjs");
const { ccc } = require("../../rebuild/native/node_modules/@ckb-ccc/core");
const signGroup = require("../../rebuild/native/node_modules/@nervosnetwork/ckb-sdk-core/lib/signWitnessGroup.js").default;

function committedCell(receipt, output, index, data) {
  return { outPoint: { txHash: receipt.txHash, index: hex(index) },
    capacity: BigInt(output.capacity), lock: output.lock, type: output.type, data };
}

function sign(tx, first, count, role) {
  const walletWitnesses = tx.witnesses.slice(first + 1, first + count);
  const original = ccc.Transaction.from(tx).getWitnessArgs(first);
  const group = [{ lock: "", inputType: original?.inputType ?? "", outputType: original?.outputType ?? "" },
    ...walletWitnesses, ...tx.witnesses.slice(tx.inputs.length)];
  const hashValue = U.rawTransactionToHash(tx);
  const signatureWitness = signGroup(keys[role], hashValue, group)[0];
  return { ...tx, witnesses: tx.witnesses.map((witness, index) => index === first ? signatureWitness : witness) };
}

export async function qualifyMarket({ mintFunding, secp, chainCodes, genesisHash, commit, rpc, smtTool }) {
  const tokenUnit = 10n ** 18n;
  const terms = {
    supply: 1_000_000_000n * tokenUnit,
    linearReserve: 100_000n * UNIT,
    quadraticReserve: 900_000n * UNIT,
    capacityFloor: 300n * UNIT,
  };
  const wallet = locks[1], ownerHash = U.scriptToHash(wallet);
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
  const splitReceipt = await commit(sign(split, 0, 1, 0));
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
  const minted = await commit(sign(mint, 0, 1, 0));
  const mintedCells = mint.outputs.map((cell, index) => committedCell(minted, cell, index, mint.outputsData[index]));
  const position = (balance, revision) => ({ owner_lock_hash: ownerHash, balance: balance.toString(),
    revision: revision.toString(), active: balance > 0n });
  const prove = (op, old, next) => generateProof(domain, op, old ? [seedOwner, old] : [seedOwner], [next]);
  const boughtAmount = 520_000n * tokenUnit + tokenUnit / 3n;
  const boughtPosition = position(boughtAmount, 1n);
  const buy = buildFixedMarketTrade({ side: "buy", quantity: boughtAmount,
    marketCells: mintedCells.slice(0, 4), wallet: fragments.slice(0, 2), owner: wallet,
    deps: marketDeps, proof: prove(1, undefined, boughtPosition), fee });
  assert(buy.gross + fee + 61n * UNIT > fragment, "Fixture must require both funding fragments");
  const bought = await commit(sign(buy.tx, 4, 2, 1));
  const boughtCells = buy.tx.outputs.map((cell, index) => committedCell(bought, cell, index, buy.tx.outputsData[index]));
  assert.equal(boughtCells[0].capacity, terms.capacityFloor + launch.reserve + buy.gross);

  const soldAmount = 66_113n * tokenUnit + tokenUnit / 7n;
  const outstanding = boughtAmount - soldAmount;
  const soldPosition = position(outstanding, 2n);
  const sell = buildFixedMarketTrade({ side: "sell", quantity: soldAmount,
    marketCells: boughtCells.slice(0, 4), wallet: [boughtCells[4]], owner: wallet,
    deps: marketDeps, proof: prove(4, boughtPosition, soldPosition), fee });
  const sold = await commit(sign(sell.tx, 4, 1, 1));
  const soldCells = sell.tx.outputs.map((cell, index) => committedCell(sold, cell, index, sell.tx.outputsData[index]));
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
  const added = await commit(sign(topup, 0, 1, 0));
  const topupCell = committedCell(added, topup.outputs[0], 0, "0x");
  const withdrawal = buildFixedCustodyWithdrawal({ quantity: outstanding,
    custodyCells: [soldCells[2], soldCells[3]], wallet: [soldCells[4], topupCell], owner: wallet,
    deps: [secp, chainCodes.xudt.dep, chainCodes.custody.dep], proof: prove(5, soldPosition, position(0n, 3n)), fee });
  const withdrawn = await commit(sign(withdrawal.tx, 2, 2, 1));
  const readLive = point => rpc("get_live_cell", [{ tx_hash: point.txHash, index: point.index }, true]);
  const marketLive = await readLive(soldCells[0].outPoint);
  const xudtLive = await readLive({ txHash: withdrawn.txHash, index: "0x2" });
  const custodyLive = await readLive({ txHash: withdrawn.txHash, index: "0x0" });
  assert.equal(marketLive.status, "live");
  assert.equal(xudtLive.status, "live");
  assert.equal(custodyLive.status, "live");
  assert.equal(xudtLive.cell.data.content, hx(le(outstanding, 16)));
  assert.equal(decodeFixedCustodyState(b(custodyLive.cell.data.content)).amount, seedQuantity);
  assert.equal(decodeFixedCustodyState(b(marketLive.cell.data.content)).amount + seedQuantity + outstanding, terms.supply);
  return { terms, domain, minted, bought, sold, withdrawn,
    seedQuantity, boughtAmount, soldAmount, withdrawnAmount: outstanding, buyGross: buy.gross, sellGross: sell.gross,
    withdrawalTokenCapacity: withdrawal.tokenCapacity };
}
