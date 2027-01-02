/** Browser acceptance for the Brant product against live Pudge. Nothing is ever signed or sent.
 * Usage: node tests/phase2-hosted-ui.mjs <origin> [public Pudge address to view] [funded address of a community host]
 * With an address, the page sees a wallet for it that holds no key and declines every request. */
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { chromium } from "playwright-core";

const [base, owner, host] = process.argv.slice(2);
if (!base) throw Error("Pass the Brant preview origin");
const shots = process.env.BRANT_UI_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe" });

async function open({ width = 1440, theme = "dark", wallet = false, as = owner } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  await context.addInitScript(({ owner, theme, wallet }) => {
    localStorage.setItem("brant-theme", theme);
    if (!wallet) return;
    const listeners = new Set(); let slow = false;
    const decline = async () => { window.signRequests = (window.signRequests ?? 0) + 1; await window.walletBox?.(); throw window.refusal ?? Error("User rejected the request"); };
    const signer = { connect: async () => {}, isConnected: async () => { if (sessionStorage.wakeAt && Date.now() < Number(sessionStorage.wakeAt)) return false; if (slow) await new Promise(done => setTimeout(done, 2_000)); return true; }, getNetwork: async () => "nervos_testnet", switchNetwork: async () => {},
      getAccount: async () => { if (window.walletDown) throw Error("Wallet is not answering"); return [owner]; }, getPublicKey: async () => [{ address: owner, publicKey: "0x02" + "11".repeat(32) }],
      signMessage: decline, signTransaction: decline, on: (_, listener) => listeners.add(listener), removeListener: (_, listener) => listeners.delete(listener) };
    window.announceWalletChange = () => { slow = true; for (const listener of [...listeners]) listener(); };
    window.utxoGlobal = { ckbSigner: signer, bitcoinSigner: signer, dogeSigner: signer };
    localStorage.setItem("ccc-connection-info", JSON.stringify({ signerName: "CKB", walletName: "UTXO Global Wallet" }));
  }, { owner: as, theme, wallet });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  page.errors = [];
  page.on("pageerror", error => page.errors.push(error.message));
  page.on("response", response => { if (response.status() >= 400) page.errors.push(`${response.status()} ${new URL(response.url()).pathname}`); });
  return page;
}
const go = async (page, path) => {
  await page.goto(new URL(path, base).href);
  await page.waitForLoadState("networkidle", { timeout: 9_000 }).catch(() => {});
};
const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });

const probe = await open();
await go(probe, "/");
const ids = Object.fromEntries((await probe.evaluate(async () => (await fetch("/api/exchange", { method: "POST",
  headers: { "content-type": "application/json" }, body: '{"action":"catalog"}' })).json())).map(row => [row.symbol, row.id]));
const depth = (await probe.evaluate(async () => (await fetch("/api/exchange", { method: "POST",
  headers: { "content-type": "application/json" }, body: '{"action":"markets"}' })).json())).find(row => row.market.symbol === "BPT");
await probe.close();

const screens = [["markets", "/"], ["book", "/market/" + ids.BPT], ["curve", "/market/" + ids.ORCH], ["rvk", "/market/pudge-xudt"], ["portfolio", "/portfolio"],
  ["orders", "/portfolio?manage=maker"], ["recovery", "/portfolio?manage=recovery"], ["activity", "/activity"], ["launch", "/launch"],
  ["list", "/launch?mode=import"], ["community", "/community"]];
const tour = options => async () => {
  const page = await open(options);
  for (const [name, path] of screens) {
    await go(page, path);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} overflows at ${options.width ?? 1440}`);
    assert(await page.evaluate(() => [...document.querySelectorAll(".xc-tabs")].every(row => getComputedStyle(row).overflowY === "hidden")), `${name} tabs show a scrollbar`);
    assert.deepEqual(page.errors, [], name);
    await shot(page, `${options.wallet ? "wallet" : "guest"}-${options.width ?? 1440}-${name}`);
  }
  await page.close();
};
const ticket = async (page, symbol, side, amount) => {
  await go(page, "/market/" + ids[symbol]);
  await page.getByText("Spendable CKB").waitFor();
  if (side === "Sell") await page.getByRole("button", { name: "Sell", exact: true }).click();
  await page.locator(".preview-well input").fill(amount);
  await page.getByText("You receive", { exact: true }).waitFor();
  assert.match(await page.locator(".preview-estimate output").innerText(), /[1-9]/);
};
const sheet = async (page, path, action, fill) => {
  await go(page, path);
  await fill?.(page);
  await page.getByRole("button", { name: action }).first().click();
  const dialog = page.locator("dialog[open]");
  await dialog.waitFor().catch(async error => {
    await shot(page, "sheet-missing");
    throw Error(`${path} ${action}: ${(await page.locator('[role="alert"]').allInnerTexts()).join(" ") || error.message}`);
  });
  assert.match(await dialog.innerText(), /Network fee[\s\S]*Change in your spendable CKB/);
  await shot(page, "sheet-" + action.toLowerCase().replaceAll(" ", "-"));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });
};
const limit = async (page, symbol, side, price, amount) => {
  const ticket = page.locator(".preview-ticket");
  await ticket.getByRole("button", { name: "Limit" }).click();
  if (side === "Sell") await ticket.getByRole("button", { name: "Sell", exact: true }).click();
  await ticket.locator("input").nth(0).fill(price);
  await ticket.locator("input").nth(1).fill(amount);
  await page.locator(".preview-action:enabled").waitFor();
  assert.match(await ticket.innerText(), /Refundable deposit/);
};
// These share one wallet, so they run in order: a newer review takes over funds held by an older unsigned one.
const flows = async () => {
  const page = await open({ wallet: true });
  if (depth.askLevels) await ticket(page, "BPT", "Buy", "5"); else console.log("Order book buy not checked: BPT has no sell orders.");
  if (depth.bidLevels) await ticket(page, "BPT", "Sell", "100"); else console.log("Order book sell not checked: BPT has no buy orders.");
  await sheet(page, "/portfolio?manage=maker&asset=" + ids.BPT, "Continue", async at => {
    await at.locator(".xc-level input").nth(0).fill("0.02");
    await at.locator(".xc-level input").nth(1).fill("100");
  });
  for (const side of ["Buy", "Sell"]) await sheet(page, "/market/" + ids.BPT, "Review order", at => limit(at, "BPT", side, side === "Buy" ? "0.005" : "0.05", "100"));
  await sheet(page, "/launch", "Check and approve", async at => {
    await at.locator("form input").nth(0).fill("Test Coin");
    await at.locator("form input").nth(1).fill("TCOIN");
  });
  // The wallet that receives the exchange's own fees cannot host a community. Pass it as the viewed address.
  await go(page, "/community");
  await page.getByText("it cannot run a community too").waitFor();
  assert.equal(await page.getByRole("button", { name: "Continue" }).count(), 0);
  await ticket(page, "ORCH", "Buy", "50");
  const action = page.locator(".preview-action");
  if (await action.isEnabled()) {
    // Wallets refuse with errors or with plain objects, and some objects say nothing readable.
    const declined = "You declined the request in your wallet. Nothing was sent.";
    const refusals = [[undefined, declined], [{ error: { message: "User rejected" } }, declined], [{ code: 4001 }, declined],
      [{ type: "closed" }, "The wallet closed the request without approving it. Nothing was sent."]];
    for (const [index, [refusal, message]] of refusals.entries()) {
      await page.evaluate(value => { window.refusal = value; }, refusal);
      await action.click();
      await page.waitForFunction(count => window.signRequests === count, index + 1);
      await page.getByText(message).waitFor();
      assert.equal(await page.getByText("[object Object]").count(), 0);
      await page.locator(".preview-action:enabled").waitFor();
    }
  } else console.log("Wallet refusal not checked: sending is off on this server.");
  assert.deepEqual(page.errors, []);
  await page.close();
};
const balances = async () => {
  const page = await open({ wallet: true });
  // The RVK wallet balance must survive new blocks, so watch it past several refreshes.
  await go(page, "/portfolio");
  const rvk = page.locator(".xc-earlier");
  await page.waitForFunction(() => /Total RVK\s+Verified/.test(document.querySelector(".xc-earlier")?.innerText ?? ""));
  for (let second = 0; second < 25; second++) {
    assert.doesNotMatch(await rvk.innerText(), /refresh failed/);
    await page.waitForTimeout(1_000);
  }
  assert.deepEqual(page.errors, []);
  await page.close();
};
const community = async () => {
  const page = await open({ wallet: true, as: host });
  await go(page, "/community");
  await page.getByRole("button", { name: "Continue" }).first().click();
  const review = page.locator("dialog[open]"), short = page.getByText(/not enough|free CKB/i).first();
  await review.or(short).first().waitFor();
  if (!await review.count()) {
    console.log("Community review not checked. The host wallet was told:", await short.innerText());
    await shot(page, "community-short");
  } else {
    assert.match(await review.innerText(), /Network fee/);
    await review.getByRole("button", { name: "Cancel" }).click();
    await review.waitFor({ state: "hidden" });
  }
  await page.close();
};
// Wallets announce changes that end in the same account. The connection must come back by itself.
const reconnect = async () => {
  const page = await open({ wallet: true });
  await go(page, "/");
  await page.evaluate(() => { sessionStorage.wakeAt = String(Date.now() + 5_000); });
  await go(page, "/market/" + ids.ORCH);
  await page.waitForFunction(() => /ckt1/.test(document.querySelector("header button")?.innerText ?? ""));
  await ticket(page, "ORCH", "Buy", "20");
  const connected = page.locator("header button").first();
  await page.waitForFunction(() => /ckt1/.test(document.querySelector("header button")?.innerText ?? ""));
  for (const click of [false, true]) {
    await page.evaluate(() => window.announceWalletChange());
    await page.waitForFunction(() => /Checking wallet/.test(document.querySelector("header button")?.innerText ?? ""));
    if (click) await connected.click({ force: true });
    await page.waitForFunction(() => /ckt1/.test(document.querySelector("header button")?.innerText ?? ""));
    assert.equal(await page.getByText(/cancelled or rejected/).count(), 0);
    assert.equal(await page.locator(".preview-well input").inputValue(), "20");
    await page.getByText("You receive", { exact: true }).waitFor();
  }
  assert.deepEqual(page.errors, []);
  await page.close();
};
// A failed background check must not drop a verified wallet or clear the trade form. A silent wallet must still disconnect.
const jqtWallet = async () => {
  const page = await open({ wallet: true });
  const header = text => page.waitForFunction(value => new RegExp(value).test(document.querySelector("header button")?.innerText ?? ""), text, { timeout: 50_000 });
  await go(page, "/market/0x6679ff1b9535968829a51acec3a30e3905afbe12c1126af09c10ab0593f75513");
  await header("ckt1");
  return { page, header };
};
const interruption = async () => {
  const { page, header } = await jqtWallet();
  const missed = page.getByText("Your balance could not be refreshed"), input = page.locator(".preview-well input");
  await input.fill("22");
  const reads = url => url.pathname === "/api/v2/pudge-rpc" || ["testnet.ckb.dev", "testnet.ckbapp.dev"].includes(url.hostname);
  await page.route(reads, route => route.abort());
  await missed.waitFor({ timeout: 50_000 });
  await page.waitForTimeout(5_000);
  await header("ckt1");
  assert.equal(await input.inputValue(), "22");
  await page.unroute(reads);
  await missed.waitFor({ state: "hidden" });
  await header("ckt1");
  await page.close();
};
const silence = async () => {
  const { page, header } = await jqtWallet();
  await page.evaluate(() => { window.walletDown = true; });
  await header("Connect Wallet");
  await page.evaluate(() => { window.walletDown = false; });
  await header("ckt1");
  await page.close();
};
// When the browser blocks its window, JoyID adds its own approval box to the page. The review must not cover or lock it.
const walletBox = async () => {
  for (const width of [1440, 390]) {
    const page = await open({ wallet: true, width });
    await page.addInitScript(() => {
      window.walletBox = () => new Promise(done => {
        const shade = document.createElement("div"), box = document.createElement("button");
        shade.style.cssText = "position:fixed;inset:0;z-index:100001;background:rgba(0,0,0,.5)";
        box.style.cssText = "position:fixed;top:32px;left:50%;width:340px;height:110px;margin-left:-170px;z-index:100002";
        box.textContent = "Wallet approval box";
        box.onclick = () => { shade.remove(); box.remove(); done(); };
        document.body.append(shade, box);
      });
    });
    await go(page, "/market/" + ids.BPT);
    await limit(page, "BPT", "Sell", "0.05", "100");
    await page.getByRole("button", { name: "Review order" }).first().click();
    const dialog = page.locator("dialog[open]");
    await dialog.getByRole("button", { name: "Place order" }).click();
    const box = page.getByRole("button", { name: "Wallet approval box" });
    await box.waitFor();
    await shot(page, "wallet-box-" + width);
    assert.match(await dialog.innerText(), /Approve in your wallet/);
    await box.click();
    await dialog.getByText("You declined the request").waitFor();
    assert.ok(await dialog.evaluate(element => element.matches(":modal")), "the review locks the page again after the wallet answers");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.close();
  }
};
// A trade the chain rejected was never sent, so it must not stay "Confirming". Any less certain failure must stay saved.
const rejection = async () => {
  const page = await open({ wallet: true });
  const raw = "estimate_cycles: TransactionFailedToVerify: Script(TransactionScriptError { source: Inputs[0].Lock, cause: ValidationFailure: see error code 26 on page https://nervosnetwork.github.io/ckb-script-error-codes/by-data-hash/" + "52109dc9".repeat(8) + ".html#26 })";
  let message = "unused";
  await page.route("**/api/exchange", async route => {
    const { action, id } = route.request().postDataJSON();
    if (action === "submit") return route.fulfill({ status: 400, json: { error: message } });
    if (id === "test-approval") return route.fulfill({ json: { id, txHash: "0x" + "ab".repeat(32), state: "reviewed", message: "" } });
    if (action === "recover") return route.fulfill({ json: [] });
    return route.continue();
  });
  await ticket(page, "ORCH", "Buy", "20");
  const { script } = await ccc.Address.fromString(owner, new ccc.ClientPublicTestnet());
  const name = `brant.exchange.0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606.${script.hash()}`;
  const reload = async text => {
    message = text;
    await page.evaluate(([at, value]) => localStorage.setItem(at, value), [name, JSON.stringify({ id: "test-approval", txHash: "0x" + "ab".repeat(32), signed: {} })]);
    await page.reload();
    await page.getByText("Spendable CKB").waitFor();
  };
  await reload("A network path with no spaces " + "x".repeat(200));
  await page.getByText("A network path with no spaces").waitFor();
  await page.getByText("Confirming on CKB").waitFor();
  assert(await page.evaluate(at => localStorage.getItem(at), name), "An uncertain approval was dropped");
  const contained = () => page.evaluate(() => { const card = document.querySelector(".preview-ticket").getBoundingClientRect();
    return document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".preview-ticket .b-banner")].every(row => row.getBoundingClientRect().right <= card.right); });
  assert(await contained(), "A long message leaves its card");
  await shot(page, "rejection-uncertain");
  await reload(raw);
  await page.getByText("CKB checked this transaction and rejected it").waitFor();
  await page.waitForFunction(at => !localStorage.getItem(at), name);
  assert.equal(await page.getByText("Confirming on CKB").count(), 0);
  assert.equal(await page.getByText(/estimate_cycles/).count(), 0);
  assert(await contained());
  await page.locator(".preview-well input").fill("20");
  await page.locator(".preview-action:enabled").waitFor();
  await shot(page, "rejection-final");
  await page.close();
};
// A first order-book purchase also stores CKB with the tokens. The form must say so before anyone signs.
const firstPurchase = async () => {
  if (!depth.askLevels) return console.log("First order book purchase not checked: BPT has no sell orders.");
  const page = await open({ wallet: true, as: process.env.BRANT_UI_NEW_BUYER });
  await ticket(page, "BPT", "Buy", "1");
  assert.match(await page.locator(".preview-ticket-details").innerText(), /Also held with your tokens[^\d]*142 CKB/);
  await shot(page, "first-purchase");
  await page.close();
};
const chinese = async () => {
  const page = await open();
  await go(page, "/");
  await page.getByText("RVK / CKB", { exact: true }).first().waitFor();
  assert.equal(await page.getByText("RVK / CKB", { exact: true }).count(), 1, "RVK is listed more than once");
  await page.locator(".brant-locale").click();
  await go(page, "/market/" + ids.BPT);
  await page.getByText("支付预算").waitFor();
  assert.deepEqual(page.errors, []);
  await page.close();
};
const runs = { "guest desktop": tour({}), "guest mobile light": tour({ width: 390, theme: "light" }), chinese,
  ...(owner ? { "wallet mobile": tour({ width: 390, wallet: true }), "wallet flows": flows, "wallet balances": balances, reconnect, interruption, "wallet box": walletBox, "silent wallet": silence, "chain rejection": rejection } : {}),
  ...(process.env.BRANT_UI_NEW_BUYER ? { "first purchase": firstPurchase } : {}),
  ...(host ? { "community host": community } : {}) };
// BRANT_UI_RUNS="reconnect,chinese" runs only those, for machines that cannot hold every browser at once.
const chosen = process.env.BRANT_UI_RUNS?.split(",");
const selected = Object.entries(runs).filter(([name]) => !chosen || chosen.includes(name));
const results = await Promise.allSettled(selected.map(async ([name, run]) => { await run(); console.log("PASS", name); }));
await browser.close();
const failed = results.flatMap((result, index) => result.status === "rejected" ? [`${selected[index][0]}: ${result.reason.message}`] : []);
if (failed.length) { console.error("FAIL", failed.join("\n")); process.exitCode = 1; }
