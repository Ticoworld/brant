import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
import { buildVaultPublication, buildVaultSweep, buildVaultExit, recoverMakerVault } from "../../../apps/trade-testnet/lib/v2-engine/maker-vault.ts";
import { buildFundedOrders, buildFundedSweep, buildFundedExit } from "../../../apps/trade-testnet/lib/v2-engine/funded-orders.ts";
import { recoverFundedOrder } from "../../../apps/trade-testnet/lib/v2-engine/funded-order-recovery.ts";

const require = createRequire(import.meta.url);
const { U, hex, hx, keys, le, locks, snake, UNIT } = require("../../rebuild/native/src/lib.cjs");
const { ccc } = require("../../rebuild/native/node_modules/@ckb-ccc/core");

function raw(tx) {
  const point = value => ({ txHash: value.txHash, index: hex(value.index) });
  return { version: hex(tx.version), cellDeps: tx.cellDeps.map(dep => ({ outPoint: point(dep.outPoint), depType: dep.depType })),
    headerDeps: tx.headerDeps, inputs: tx.inputs.map(input => ({ previousOutput: point(input.previousOutput), since: hex(input.since) })),
    outputs: tx.outputs.map(output => ({ capacity: hex(output.capacity), lock: output.lock, ...(output.type && { type: output.type }) })),
    outputsData: tx.outputsData, witnesses: tx.witnesses };
}

export async function qualifyMakerVault({ funding, deps, codeHash, tokenCode, genesis, rpc, commit, indexerReady, restart,
  sharedCode, commonDependencies, orderModes }) {
  const { default: signGroup } = await import("../../rebuild/native/node_modules/@nervosnetwork/ckb-sdk-core/lib/signWitnessGroup.js");
  const fixtureSign = typeof signGroup === "function" ? signGroup : signGroup.default;
  const fee = 100_000n;
  const maker = locks[1], taker = locks[2], type = { ...tokenCode, args: U.scriptToHash(taker) };
  const params = { codeHash, type, deps, fee };
  function sign(tx, walletIndex, key) {
    const old = ccc.Transaction.from(tx).getWitnessArgs(walletIndex);
    const witnesses = [{ lock: "", inputType: old?.inputType ?? "", outputType: old?.outputType ?? "" }, ...tx.witnesses.slice(walletIndex + 1)];
    const next = fixtureSign(key, U.rawTransactionToHash(tx), witnesses)[0];
    return { ...tx, witnesses: tx.witnesses.map((witness, index) => index === walletIndex ? next : witness) };
  }
  const approve = (build, key) => sign(raw(build.tx), build.walletIndex, key);
  const cellsOf = (tx, hash) => tx.outputs.map(({ capacity, ...output }, index) => ({ ...output,
    capacity: BigInt(capacity), outPoint: { txHash: hash, index: hex(index) }, data: tx.outputsData[index] }));
  async function measure(build, key) {
    const tx = approve(build, key);
    const receipt = await commit(tx);
    const cells = cellsOf(tx, receipt.txHash).map((cell, index) => ({ ...cell, opening: build.openings[index] }));
    const actualFee = build.inputs.reduce((sum, cell) => sum + cell.capacity, 0n) - cells.reduce((sum, cell) => sum + cell.capacity, 0n);
    assert.equal(actualFee, fee);
    return { receipt, cells, bytes: ccc.Transaction.from(tx).toBytes().length, fee: actualFee };
  }

  const sizes = [50, 256, 1024];
  const caseSizes = [...sizes, ...orderModes.map(() => 50)];
  const sponsors = caseSizes.flatMap((count, index) => [{ lock: maker, type, capacity: hex(142n * UNIT) },
    { lock: maker, capacity: hex(BigInt(count * (index < sizes.length ? 4 : 275) + 1000) * UNIT) },
    { lock: taker, capacity: hex(BigInt(count * 4 + 1000) * UNIT) }]);
  const committedFunding = await commit(sign({ version: "0x0", headerDeps: [], cellDeps: deps,
    inputs: [{ previousOutput: funding.outPoint, since: "0x0" }],
    outputs: [...sponsors, { lock: taker, capacity: hex(funding.capacity - sponsors.reduce((sum, cell) => sum + BigInt(cell.capacity), fee)) }],
    outputsData: [...sponsors.map((cell, index) => cell.type ? hx(le(BigInt(caseSizes[index / 3]) * 10n ** 18n, 16)) : "0x"), "0x"],
    witnesses: ["0x"],
  }, 0, keys[2]));
  const outputs = committedFunding.receipt.transaction.outputs;
  const outputsData = committedFunding.receipt.transaction.outputs_data;
  const fragments = cellsOf({ outputs: outputs.map(output => ({ capacity: output.capacity,
    lock: { codeHash: output.lock.code_hash, hashType: output.lock.hash_type, args: output.lock.args },
    ...(output.type && { type: { codeHash: output.type.code_hash, hashType: output.type.hash_type, args: output.type.args } }) })), outputsData }, committedFunding.txHash);

  const makeLevels = count => Array.from({ length: count }, (_, index) => ({ side: index % 2 ? "ask" : "bid",
    total: 10n ** 18n, remaining: 10n ** 18n, quote: (index % 2 ? 2n : 1n) * UNIT + BigInt(index) }));
  const books = [];
  for (const [i, count] of sizes.entries()) {
    const levels = makeLevels(count);
    const publication = buildVaultPublication({ ...params, owner: maker, wallet: fragments.slice(i * 3, i * 3 + 2), levels });
    const published = await measure(publication, keys[1]);
    const live = { cell: published.cells[0], book: publication.book };
    const quantities = levels.map(() => 10n ** 18n / 2n);
    const sweep = buildVaultSweep({ ...params, owner: taker, wallet: [fragments[i * 3 + 2]], fills: [{ live, quantities }] });
    const planned = sweep.states[0];
    assert.equal(planned.tokenDelta, 0n);
    assert.equal(planned.book.levels.filter(level => level.remaining === 5n * 10n ** 17n).length, count);
    books.push({ count, publication, published, sweep });
  }
  const txs = books.map(book => approve(book.sweep, keys[2]));
  const altered = { ...txs[0], outputs: txs[0].outputs.map((output, i) => ({ ...output,
    capacity: hex(BigInt(output.capacity) + (i === 0 ? -1n : 1n)) })) };
  let rejected;
  await assert.rejects(rpc("estimate_cycles", [snake(sign(altered, 1, keys[2]))]), error => {
    rejected = error.message;
    return rejected.includes(`${codeHash.slice(2)}.html#27`);
  });
  const opening = ccc.WitnessArgs.fromBytes(ccc.bytesFrom(txs[0].witnesses[0]));
  const changedBook = Buffer.from(ccc.bytesFrom(opening.lock));
  changedBook[110 + 33] ^= 1;
  const badOpening = { ...txs[0], witnesses: [ccc.WitnessArgs.from({ ...opening, lock: hx(changedBook) }).toHex(),
    ...txs[0].witnesses.slice(1)] };
  let rejectedOpening;
  await assert.rejects(rpc("estimate_cycles", [snake(sign(badOpening, 1, keys[2]))]), error => {
    rejectedOpening = error.message;
    return rejectedOpening.includes(`${codeHash.slice(2)}.html#25`);
  });
  const costs = await Promise.all(txs.map(tx => rpc("estimate_cycles", [snake(tx)])));
  const launched = performance.now();
  const submitted = await Promise.all(txs.map(tx => rpc("send_transaction", [snake(tx), "passthrough"])));
  let receipts;
  for (let i = 0; i < 50; i++) {
    const found = await Promise.all(submitted.map(hash => rpc("get_transaction", [hash])));
    if (found.every(record => record?.tx_status.status === "committed")) { receipts = found; break; }
    await rpc("generate_block");
  }
  assert(receipts, "Vault fills failed to commit");
  for (const receipt of receipts) assert.equal(await rpc("get_block_hash", [receipt.tx_status.block_number]), receipt.tx_status.block_hash);
  const concurrency = { elapsedMilliseconds: performance.now() - launched,
    sameBlock: new Set(receipts.map(receipt => receipt.tx_status.block_hash)).size === 1 };

  const latest = receipts.map((receipt, i) => cellsOf(txs[i], receipt.transaction.hash));
  const batch = buildVaultSweep({ ...params, owner: taker, wallet: [latest[0].at(-1)],
    fills: books.slice(0, 2).map(({ count, sweep }, i) => ({ live: { cell: latest[i][0], book: sweep.states[0].book },
      quantities: Array.from({ length: count }, (_, level) => level < 2 ? 10n ** 18n / 4n : 0n) })) });
  const batched = await measure(batch, keys[2]);

  await restart();
  const result = [];
  for (const [i, { count, publication, published, sweep }] of books.entries()) {
    await indexerReady();
    const start = performance.now();
    const request = { genesis, codeHash, type, root: published.cells[0].outPoint };
    const recovered = await recoverMakerVault(rpc, request);
    const recoveryMs = performance.now() - start;
    assert.equal(recovered.state, "live");
    assert.equal(recovered.transitions, i < 2 ? 2 : 1);
    assert.deepEqual(recovered.book.levels, i < 2 ? batch.states[i].book.levels : sweep.states[0].book.levels);
    const makerWallet = [published.cells.at(-1)];
    const modified = count === 50 ? await measure(buildVaultPublication({ ...params, owner: maker, wallet: makerWallet,
      replacing: recovered, levels: recovered.book.levels.slice(0, 25) }), keys[1]) : undefined;
    if (modified) await indexerReady();
    const replacement = modified ? await recoverMakerVault(rpc, { ...request, root: modified.cells[0].outPoint }) : recovered;
    if (modified) assert.equal(replacement.book.levels.length, 25);
    const exit = await measure(buildVaultExit({ ...params, owner: maker, wallet: modified ? [modified.cells.at(-1)] : makerWallet,
      live: replacement }), keys[1]);
    await indexerReady();
    assert.equal((await recoverMakerVault(rpc, request)).state, "closed");
    result.push({ levels: count, publication: published, fill: receipts[i], cycleEstimate: costs[i].cycles,
      modified, exit, recoveryMs, signedBytes: ccc.Transaction.from(txs[i]).toBytes().length,
      occupied: publication.occupied, bidPrincipal: publication.liabilities.capacity, askInventory: publication.liabilities.tokens,
      lockedCapacity: published.cells[0].capacity, filledAskGross: sweep.states[0].askGross, filledBidGross: sweep.states[0].bidGross,
      fee });
  }
  const standalone = [];
  for (const [i, mode] of orderModes.entries()) {
    const levels = makeLevels(50), startIndex = (sizes.length + i) * 3;
    const config = { ...params, codeHash: mode.codeHash, deps: mode.deps, compact: mode.name === "compact" };
    const published = await measure(buildFundedOrders({ ...config, owner: maker,
      wallet: fragments.slice(startIndex, startIndex + 2), orders: levels.map(({ total, ...level }) => ({ ...level, type, quantity: total })) }), keys[1]);
    const roots = published.cells.slice(0, levels.length);
    const sweep = buildFundedSweep({ ...config, owner: taker, wallet: [fragments[startIndex + 2]],
      fills: roots.map(cell => ({ cell, type, quantity: 10n ** 18n / 2n })) });
    const traded = await measure(sweep, keys[2]);
    await indexerReady();
    const opened = performance.now();
    const live = [];
    for (const root of roots) {
      const recovered = await recoverFundedOrder(rpc, { genesis, codeHash: mode.codeHash, type, root: root.outPoint });
      assert.equal(recovered.state, "live");
      live.push(recovered.latest);
    }
    const recoveryMs = performance.now() - opened;
    const exit = await measure(buildFundedExit({ ...config, owner: maker, wallet: [published.cells.at(-1)], recover: live }), keys[1]);
    const lockedCapacity = roots.reduce((sum, cell) => sum + cell.capacity, 0n);
    const occupied = sweep.quotes.reduce((sum, quote) => sum + quote.deposit, 0n);
    const bidPrincipal = levels.filter(level => level.side === "bid").reduce((sum, level) => sum + level.quote, 0n);
    const askInventory = levels.filter(level => level.side === "ask").reduce((sum, level) => sum + level.total, 0n);
    assert.equal(lockedCapacity, occupied + bidPrincipal);
    assert(sweep.quotes.every(quote => quote.sponsoredCapacity === 0n));
    const takerDebit = sweep.inputs.at(-1).capacity - traded.cells.at(-1).capacity - fee;
    assert.equal(takerDebit, result[0].filledAskGross - result[0].filledBidGross);
    standalone.push({ mode, published, traded, exit, recoveryMs, levels: levels.length, occupied, bidPrincipal, askInventory, lockedCapacity, takerDebit });
  }
  return { results: result, concurrency, sharedCode, commonDependencies, rejected, rejectedOpening, batched, standalone };
}
