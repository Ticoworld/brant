import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { openSync, closeSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { prepareExchangeOperation } from "../../../apps/trade-testnet/lib/v2-engine/exchange-operations.ts";
import { exchangeWalletTerms } from "../../../apps/trade-testnet/lib/v2-engine/exchange-funding.ts";
import { signFundedOrderReview } from "../../../apps/trade-testnet/lib/v2-engine/funded-order-review.ts";
import { exchangeCodeDep } from "../../../apps/trade-testnet/lib/v2-engine/exchange-manifest.ts";
import { discoverFeeCollectors } from "../../../apps/trade-testnet/lib/v2-engine/fee-collector.ts";
import { canonicalFundedTransaction, fundedOutputOf } from "../../../apps/trade-testnet/lib/v2-engine/funded-order-recovery.ts";
import { raw } from "./qualify-maker-vault.mjs";
import { createExchangeProductFixtures } from "./qualify-exchange-product.mjs";

const require = createRequire(new URL("../../../apps/trade-testnet/package.json", import.meta.url));
const { ccc } = require("@ckb-ccc/core");
const { cccA } = require("@ckb-ccc/core/advanced");
const { chromium } = require("playwright-core");
const convert = cccA.JsonRpcTransformers;
const app = resolve(import.meta.dirname, "../../../apps/trade-testnet");
const point = (txHash, index = 0) => ({ txHash, index: ccc.numToHex(index) });
const textPoint = (txHash, index = 0) => `${txHash}:${index}`;
const encode = data => JSON.stringify(data, (_, value) => typeof value === "bigint" ? value.toString() : value, 2);

export async function qualifyExchangeBrowser(context, evidence) {
  const { rpc, rpcAddress, exchange, smtTool, commit, indexerReady } = context;
  const { manifest } = exchange;
  const wallets = await createExchangeProductFixtures(context);
  await indexerReady();
  const reviewContext = wallet => ({ ...wallet, walletBlocked: new Set(), collectorBlocked: new Set() });
  const onChain = async (wallet, job) => {
    const plan = await prepareExchangeOperation(rpc, manifest, job, reviewContext(wallet));
    const signed = await signFundedOrderReview(wallet.signer, plan.review, { owner: wallet.owner, genesis: manifest.genesis, feeRate: plan.feeRate });
    const receipt = await commit(raw(signed));
    await indexerReady();
    return receipt.txHash;
  };
  await onChain(wallets.platform, { action: "register", shards: 3 });
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port, base = `http://127.0.0.1:${port}`;
  await new Promise(done => listener.close(done));
  const logfile = openSync(join(evidence, "exchange-app.log"), "a");
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: app, stdio: ["ignore", logfile, logfile], env: { ...process.env,
      BRANT_LAUNCH_SQLITE_PATH: join(evidence, "isolated-launch.sqlite"),
      BRANT_P23_ISOLATED: "1", BRANT_P23_BROWSER_FIXTURE: "1", BRANT_P23_RPC: rpcAddress,
      BRANT_P23_MANIFEST: join(evidence, "exchange-manifest.json"), BRANT_P23_JOURNAL: exchange.path, BRANT_P23_SMT_TOOL: smtTool },
  });
  closeSync(logfile);
  async function stop() {
    if (server.exitCode !== null || server.signalCode !== null) return;
    const done = once(server, "exit");
    server.kill();
    await done;
  }
  let browser;
  const results = [], pageErrors = [];
  try {
    let ready;
    for (let retry = 0; retry < 120; retry++) {
      assert.equal(server.exitCode, null, "Next exited before accepting requests");
      const response = await fetch(base + "/api/exchange").catch(() => null);
      if (response?.ok) { ready = await response.json(); break; }
      await delay(500);
    }
    assert.equal(ready?.manifest.genesis, manifest.genesis, "Native manifest did not load through Next");
    browser = await chromium.launch({ executablePath: process.env.BRANT_P23_CHROMIUM, headless: true });
    const shortcuts = new Map();
    const setup = async (wallet, kind) => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.hostname === "127.0.0.1") return route.continue();
        return route.abort();
      });
      page.on("pageerror", error => pageErrors.push(error.message));
      await page.exposeFunction("approveBrantFixture", async (transaction, index, inputs) => {
        const tx = ccc.Transaction.from(convert.transactionTo(transaction));
        tx.inputs.forEach((input, position) => {
          input.cellOutput = ccc.CellOutput.from(inputs[position]);
          input.outputData = inputs[position].data;
        });
        assert(tx.inputs[index].cellOutput.lock.eq(wallet.owner));
        const prepared = kind === "joy" ? tx : await wallet.signer.prepareTransaction(tx);
        const signed = await wallet.signer.signOnlyTransaction(prepared);
        assert.equal(signed.hash(), tx.hash());
        shortcuts.set(page, signed.hash());
        return convert.transactionFrom(signed);
      });
      const fixture = { owner: JSON.parse(encode(wallet.owner)), kind,
        witnessBytes: wallet.joyWitnessBytes, identity: kind === "joy" ? await wallet.signer.getIdentity() : undefined };
      await page.addInitScript(config => {
        window.brantP23Wallet = { ...config, approve: (...args) => window.approveBrantFixture(...args) };
      }, fixture);
      await page.goto(base + "/exchange");
      await page.getByRole("heading", { name: "Exchange", exact: true }).waitFor();
      await page.getByRole("button", { name: "Connect wallet", exact: true }).click();
      await page.getByRole("button", { name: "Switch wallet", exact: true }).waitFor({ timeout: 12_000 });
      return page;
    };
    const maker = await setup(wallets.maker, "secp"), taker = await setup(wallets.taker, "omni"), community = await setup(wallets.community, "joy");
    const open = (page, tab) => page.getByRole("navigation", { name: "Exchange navigation" }).getByRole("button", { name: tab, exact: true }).click();
    const reviewPanel = page => page.getByRole("complementary", { name: "Transaction review" });
    const review = async (page, name) => {
      const received = page.waitForResponse(response => response.url() === base + "/api/exchange" &&
        ["operation", "sweep"].includes(response.request().postDataJSON()?.action));
      await page.getByRole("button", { name, exact: true }).click();
      const response = await received;
      const body = await response.json();
      assert(response.ok(), JSON.stringify(body));
      await reviewPanel(page).getByRole("heading", { name: "Review transaction" }).waitFor();
      return body;
    };
    const mine = async txHash => {
      for (let i = 0; i < 16; i++) {
        const { tx_status: status } = await rpc("get_transaction", [txHash, "0x1"]);
        if (status?.status === "committed") {
          assert.equal(await rpc("get_block_hash", [status.block_number]), status.block_hash);
          await indexerReady();
          return status;
        }
        await rpc("generate_block");
      }
      assert.fail(`No canonical receipt for ${txHash}`);
    };
    const measure = async txHash => {
      const { transaction, cycles } = await rpc("get_transaction", [txHash]);
      const signed = ccc.Transaction.from(convert.transactionTo(transaction));
      const sources = await Promise.all(transaction.inputs.map(async ({ previous_output }) =>
        fundedOutputOf(await canonicalFundedTransaction(rpc, previous_output.tx_hash), Number(BigInt(previous_output.index))).capacity));
      return { serializedBytes: signed.toBytes().length, networkFee: (sources.reduce((a, b) => a + b, 0n) -
        signed.getOutputsCapacity()).toString(), cycles };
    };
    const confirm = async (page, name, planned) => {
      const response = page.waitForResponse(response => response.url() === base + "/api/exchange" && response.request().postDataJSON()?.action === "submit");
      await reviewPanel(page).getByRole("button", { name: "Approve with wallet" }).click();
      const submission = await response;
      const body = await submission.json();
      assert(submission.ok(), JSON.stringify(body));
      assert.equal(body.txHash, planned.txHash);
      const receipt = await mine(body.txHash);
      await page.getByText("Confirmed on CKB. Wallet funding is released.", { exact: true }).waitFor();
      const measureReceipt = await measure(body.txHash);
      assert.equal(measureReceipt.networkFee, planned.fee);
      results.push({ name, txHash: body.txHash, blockHash: receipt.block_hash, planned, ...measureReceipt });
      return body.txHash;
    };
    const list = async (page, symbol) => {
      await open(page, "Markets");
      await page.getByRole("button", { name: "Refresh markets", exact: true }).click();
      await page.getByRole("button", { name: new RegExp(symbol) }).first().click();
    };
    const selectBook = (page, book) => page.getByLabel("Liquidity pool").selectOption(book);
    const post = async (book, ladder, root) => {
      await open(maker, "Maker");
      await maker.getByLabel("Token", { exact: true }).selectOption(wallets.type.hash());
      await selectBook(maker, book);
      await maker.getByLabel("Order or ladder").fill(ladder);
      if (book.startsWith("vault")) await maker.getByLabel("Original vault reference for replacement").fill(root ?? "");
      const button = book.startsWith("vault") ? "Review vault" : "Review orders";
      return confirm(maker, root ? "vault replacement" : `${book} publication`, await review(maker, button));
    };
    const fillBook = async (page, book, requested) => {
      await selectBook(page, book);
      await page.getByRole("button", { name: "Load live depth", exact: true }).click();
      await page.getByRole("table").waitFor();
      for (const [position, amount] of requested.entries()) await page.getByLabel(/Amount for level/).nth(position).fill(amount);
      return review(page, "Review book trade");
    };

    await open(maker, "Launch");
    await maker.getByLabel("Token name").fill("Silver Juniper");
    await maker.getByLabel("Ticker").fill("JUN");
    const launch = await confirm(maker, "fractional launch", await review(maker, "Review token launch"));
    await open(maker, "Import");
    await maker.getByLabel("Token output reference").fill(textPoint(wallets.issuance.txHash));
    await maker.getByLabel("Display name").fill("External Token");
    await maker.getByLabel("Ticker").fill("EXT");
    await maker.getByRole("button", { name: "Verify and import" }).click();
    await maker.getByText("EXT is verified and ready for funded orders.").waitFor();
    await list(community, "EXT");
    await open(community, "Community");
    await community.getByLabel("Featured markets").selectOption(wallets.type.hash());
    const registry = await confirm(community, "community registration", await review(community, "Review community registration"));
    const link = await community.getByRole("link", { name: "Open shareable referral link" }).getAttribute("href");
    assert(link.includes(encodeURIComponent(textPoint(registry))));
    await list(taker, "JUN");
    await taker.getByLabel("Community referral").fill(textPoint(registry));
    await taker.getByRole("button", { name: "Refresh launch balance" }).click();
    await taker.getByLabel("Token amount", { exact: true }).fill("3");
    const launchReview = await review(taker, "Review launch trade");
    assert(BigInt(launchReview.fees.community) > 0n);
    await confirm(taker, "one-sided referred launch buy", launchReview);
    assert.equal(launchReview.inputs[0].outPoint.txHash, launch);

    const vault = await post("vaultFee", "ask 1 3\nask 2 7");
    const replacement = await post("vaultFee", "ask 1 3\nask 2 8", textPoint(vault));
    await list(taker, "EXT");
    const multi = await fillBook(taker, "vaultFee", ["1", "2"]);
    assert.equal(multi.quantity, "300000000");
    assert.equal(multi.gross, "1100000000");
    await taker.screenshot({ path: join(evidence, "exchange-sweep-review.png"), fullPage: true });
    await confirm(taker, "two-level vault sweep", multi);
    await open(maker, "Maker");
    await selectBook(maker, "vaultFee");
    await maker.getByLabel("Original order or vault reference").fill(textPoint(replacement));
    await confirm(maker, "vault exit", await review(maker, "Review cancellation or exit"));

    const raceOrder = await post("standaloneFee", "ask 1 5");
    await list(community, "EXT");
    await list(taker, "EXT");
    await taker.getByLabel("Community referral").fill("");
    const losing = await fillBook(community, "standaloneFee", ["1"]);
    const winning = await fillBook(taker, "standaloneFee", ["1"]);
    assert.equal(losing.inputs[0].outPoint.txHash, raceOrder);
    let release, reached;
    const waiting = new Promise(done => { reached = done; });
    const pause = new Promise(done => { release = done; });
    const hold = async route => {
      if (route.request().postDataJSON()?.action !== "submit") return route.fallback();
      reached();
      await pause;
      await route.fallback();
    };
    await community.route(base + "/api/exchange", hold);
    await reviewPanel(community).getByRole("button", { name: "Approve with wallet" }).click();
    try {
      await Promise.race([waiting, delay(15_000).then(() => { throw Error("Losing wallet did not submit an approval"); })]);
      await confirm(taker, "competing fill winner", winning);
    } finally { release(); }
    await community.getByText("Another transaction used an input first.", { exact: false }).waitFor();
    await community.unroute(base + "/api/exchange", hold);
    const staleResult = community.waitForResponse(response => response.url() === base + "/api/exchange" &&
      response.request().postDataJSON()?.action === "sweep");
    await community.getByRole("button", { name: "Review book trade", exact: true }).click();
    const stale = await staleResult;
    assert.equal(stale.status(), 409);
    assert.match((await stale.json()).error, /Order quote changed/);
    await community.getByRole("button", { name: "Refresh live quote" }).click();
    await community.getByRole("table").waitFor({ state: "hidden" });
    await reviewPanel(community).waitFor({ state: "hidden" });
    await community.reload();
    await community.getByRole("button", { name: "Connect wallet" }).click();
    await community.getByRole("button", { name: "Switch wallet" }).waitFor();
    await community.getByText("Another transaction used an input first.", { exact: false }).waitFor();
    assert.equal(shortcuts.get(community), losing.txHash);

    const exitOrder = await post("standaloneFee", "ask 1 9");
    await open(maker, "Maker");
    await maker.getByLabel("Original order or vault reference").fill(textPoint(exitOrder));
    await confirm(maker, "standalone cancellation", await review(maker, "Review cancellation or exit"));

    // A pending claim consumes both community shards while the trade route is reviewed.
    const contendedOrder = await post("standaloneFee", "ask 1 4");
    const collect = await prepareExchangeOperation(rpc, manifest, { action: "claim", shards: [] }, reviewContext(wallets.community));
    const claimTx = await signFundedOrderReview(wallets.community.signer, collect.review, { owner: wallets.community.owner,
      genesis: manifest.genesis, feeRate: collect.feeRate });
    const pending = await rpc("send_transaction", [convert.transactionFrom(claimTx), "passthrough"]);
    await list(taker, "EXT");
    await taker.getByLabel("Community referral").fill(textPoint(registry));
    const fallback = await fillBook(taker, "standaloneFee", ["1"]);
    assert.equal(fallback.inputs[0].outPoint.txHash, contendedOrder);
    assert.equal(fallback.fees.community, "0");
    assert.match(fallback.disclosure, /busy or unavailable/);
    await confirm(taker, "contended collector fallback", fallback);
    assert.equal((await rpc("get_transaction", [pending, "0x1"])).tx_status.status, "committed");

    const registered = fundedOutputOf(await canonicalFundedTransaction(rpc, registry), 0);
    const profile = exchangeWalletTerms(manifest, wallets.community.owner, wallets.community.joyWitnessBytes);
    const retiring = ccc.Transaction.from({ cellDeps: [...profile.deps, exchangeCodeDep(manifest.codes.community)],
      inputs: [{ previousOutput: registered.outPoint }], outputs: [{ lock: wallets.community.owner, capacity: registered.capacity - 10_000n }],
      outputsData: ["0x"], witnesses: ["0x"] });
    const signedRetire = await signFundedOrderReview(wallets.community.signer, { tx: retiring, inputs: [registered], walletIndex: 0, fee: 10_000n },
      { owner: wallets.community.owner, genesis: manifest.genesis, feeRate: BigInt((await rpc("tx_pool_info")).min_fee_rate) });
    await commit(raw(signedRetire)); await indexerReady();
    await post("standaloneFee", "ask 1 5");
    await list(taker, "EXT");
    const retired = await fillBook(taker, "standaloneFee", ["1"]);
    assert.match(retired.disclosure, /registration is unavailable/);
    await confirm(taker, "retired registration fallback", retired);

    await open(community, "Community");
    await community.getByLabel("Community registration").fill(textPoint(registry));
    await community.getByRole("button", { name: "View community and leaderboard" }).click();
    await community.getByText("Featured", { exact: false }).last().waitFor();
    await community.screenshot({ path: join(evidence, "exchange-community.png"), fullPage: true });
    await confirm(community, "replacement community collector", await review(community, "Review community registration"));
    await community.getByRole("button", { name: "View community and leaderboard" }).click();
    await confirm(community, "browser collector claim", await review(community, "Review collector claim"));
    await confirm(community, "offline community collector setup", await review(community, "Review community registration"));
    const offlineOrder = await post("standaloneFee", "ask 1 6");
    await open(maker, "Recovery");
    await maker.getByLabel("Token", { exact: true }).selectOption(wallets.type.hash());
    await selectBook(maker, "standaloneFee");
    await maker.getByLabel("Original publication reference").fill(textPoint(offlineOrder));
    await list(taker, "JUN");
    await open(taker, "Recovery");
    await taker.getByLabel("Custody tokens to withdraw").fill("1");
    await open(community, "Recovery");
    await stop();
    assert.equal(await fetch(base + "/api/exchange").then(() => true, () => false), false);

    async function independent(page, label, button) {
      await page.getByRole("button", { name: button, exact: true }).click();
      await reviewPanel(page).waitFor();
      await reviewPanel(page).getByRole("button", { name: "Approve with wallet" }).click();
      await page.getByText(/Recovery submitted to the local node/).waitFor();
      const hash = shortcuts.get(page);
      const receipt = await mine(hash);
      results.push({ name: label, txHash: hash, blockHash: receipt.block_hash, ...await measure(hash) });
    }
    await independent(maker, "backend-offline secp cancellation", "Review independent exit");
    const download = taker.waitForEvent("download");
    await taker.getByRole("button", { name: "Save custody proof request" }).click();
    const file = join(evidence, "offline-withdrawal-request.json");
    await (await download).saveAs(file);
    const proof = join(evidence, "offline-withdrawal-proof.json");
    execFileSync(smtTool, ["proof-phase2", file, proof]);
    await taker.getByLabel("Proof from local Brant custody tool").setInputFiles(proof);
    await independent(taker, "backend-offline OmniLock custody withdrawal", "Review independent custody withdrawal");
    await independent(community, "backend-offline JoyID collector claim", "Review independent collector claim");
    const live = await discoverFeeCollectors(rpc, { genesis: manifest.genesis, codeHash: manifest.codes.collector.codeHash,
      beneficiary: wallets.community.owner.hash() });
    assert.equal(live.cells.length, 0);
    assert.deepEqual(pageErrors, []);
    const report = { nativeGenesis: manifest.genesis, results, losing: losing.txHash, winner: winning.txHash, pageErrors };
    writeFileSync(join(evidence, "exchange-browser.json"), encode(report));
    return report;
  } catch (error) {
    if (browser) for (const [index, page] of browser.contexts().flatMap(ctx => ctx.pages()).entries()) {
      await page.screenshot({ path: join(evidence, `exchange-failure-${index}.png`), fullPage: true }).catch(() => {});
      writeFileSync(join(evidence, `exchange-failure-${index}.txt`), await page.locator("body").innerText().catch(() => ""));
    }
    writeFileSync(join(evidence, "exchange-browser-partial.json"), encode({ results, pageErrors }));
    throw error;
  } finally {
    await browser?.close();
    await stop();
  }
}
