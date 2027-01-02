/** Recovery with Brant's server stopped, in a real browser against live Pudge. Nothing is ever signed or sent.
 * Usage: node tests/recovery-offline.mjs <public Pudge address holding tokens in Brant> <manifest file> [copy]
 * The default run follows a browser that visited Brant before. "copy" checks the exported page for one that never did.
 * Needs a finished production build in R7_NEXT_DIST_DIR. The wallet holds no key and declines every request. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ccc } from "@ckb-ccc/core";
import { chromium } from "playwright-core";

const [owner, manifest, part] = process.argv.slice(2);
if (!owner || !manifest) throw Error("Pass a public Pudge address and a manifest file");
const port = part === "copy" ? 4188 : 4187, base = `http://127.0.0.1:${port}`, page1 = "/portfolio?manage=recovery";
/** False when this wallet has nothing in Brant, so a withdrawal cannot be built. */
const holdsTokens = async page => {
  await page.getByText(/^Available |no tokens held in Brant/).first().waitFor();
  if (await page.getByRole("button", { name: "Recover to wallet" }).count()) return true;
  console.log("Withdrawal not checked: this wallet holds no tokens in Brant.");
  return false;
};
const logoShown = () => [...document.querySelectorAll("header img")].some(image => image.naturalWidth);
const folder = await mkdtemp(join(tmpdir(), "brant-offline-"));
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "-p", String(port)], {
  stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, BRANT_P24_PUDGE: "1", BRANT_P24_MANIFEST: manifest, BRANT_P24_JOURNAL: join(folder, "journal.sqlite"),
    BRANT_P24_ENABLE_SUBMISSION: "1", BRANT_P24_ORIGIN: "https://brant.invalid",
    BRANT_P24_FEATURED_MARKETS: JSON.stringify([{ symbol: "ACPT", name: "Acceptance", decimals: 8, launch: true, source: { txHash: "0xf5549821858479531cc5a41fc0ce2d3c8236b0cdf783f22c30827cafae981362", index: "0x0" } }]) } });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe" });
/** Someone who never opened Brant can use a plain copy of the page from any web server. */
async function recoverFromCopy(context) {
  const copy = join(folder, "copy"), saving = spawn(process.execPath, ["scripts/export-recovery.mjs", base, copy, "/brant/v1/", "test"], { stdio: "inherit" });
  assert.equal((await once(saving, "exit"))[0], 0);
  server.kill();
  await once(server, "exit");
  const types = { js: "text/javascript", css: "text/css", svg: "image/svg+xml", html: "text/html" };
  const host = createServer(async (request, response) => {
    const name = decodeURIComponent(new URL(request.url, "http://copy").pathname), file = name === "/brant/v1/" ? "/index.html" : name.replace(/^\/brant\/v1/, "");
    const body = request.method === "GET" && name.startsWith("/brant/v1/") && await readFile(join(copy, ...file.split("/").filter(part => part && part !== ".."))).catch(() => undefined);
    response.writeHead(body ? 200 : 404, { "content-type": types[file.split(".").pop()] ?? "application/octet-stream" }).end(body);
  }).listen(0, "127.0.0.1");
  await once(host, "listening");
  const other = await context.newPage();
  other.setDefaultTimeout(40_000);
  await other.goto(`http://127.0.0.1:${host.address().port}/brant/v1/`);
  await other.reload();
  await other.getByText("This is the independent copy.").waitFor();
  await other.waitForFunction(logoShown);
  await other.waitForFunction(() => /ckt1/.test(document.querySelector("header button")?.innerText ?? ""));
  if (await holdsTokens(other)) {
    await other.getByRole("button", { name: "Max" }).click();
    await other.getByRole("button", { name: "Recover to wallet" }).click();
    await other.locator("dialog[open]").getByText("Network fee").waitFor();
  }
  for (const [width, name] of process.env.BRANT_UI_SHOTS ? [[1440, "desktop"], [390, "mobile"]] : []) {
    await other.setViewportSize({ width, height: 900 });
    await other.screenshot({ path: `${process.env.BRANT_UI_SHOTS}/copy-${name}.png`, fullPage: true });
  }
  host.closeAllConnections(); host.close();
  console.log("PASS a plain copy of the page reads CKB without Brant");
}
try {
  await new Promise((done, fail) => { server.stdout.on("data", data => /Ready/.test(data) && done()); server.once("exit", () => fail(Error("The server did not start"))); });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(owner => {
    const decline = async () => { window.signRequests = (window.signRequests ?? 0) + 1; throw Error("User rejected the request"); };
    const signer = { connect: async () => {}, isConnected: async () => true, getNetwork: async () => "nervos_testnet", switchNetwork: async () => {}, getAccount: async () => [owner],
      getPublicKey: async () => [{ address: owner, publicKey: "0x02" + "11".repeat(32) }], signMessage: decline, signTransaction: decline, on: () => {}, removeListener: () => {} };
    window.utxoGlobal = { ckbSigner: signer, bitcoinSigner: signer, dogeSigner: signer };
    localStorage.setItem("ccc-connection-info", JSON.stringify({ signerName: "CKB", walletName: "UTXO Global Wallet" }));
  }, owner);
  const page = await context.newPage();
  page.setDefaultTimeout(40_000);
  if (part === "copy") await recoverFromCopy(context); else {
  await page.goto(base + page1);
  await page.getByText("This page is saved in this browser").waitFor();
  console.log("PASS the page is saved for offline use");

  // Stop Brant completely. Everything below runs with no server at all.
  server.kill();
  await once(server, "exit");
  await assert.rejects(fetch(base), "The server is still running");
  const answered = [];
  page.on("response", response => { if (!response.fromServiceWorker() && new URL(response.url()).origin === base) answered.push(response.url()); });

  await page.goto(base + "/market/anything");
  await page.getByRole("heading", { name: "How this works" }).waitFor();
  await page.waitForFunction(logoShown);
  console.log("PASS any Brant address opens Recovery while the server is down");
  const holding = await holdsTokens(page);
  await page.getByText(/No open orders found|Holding/).first().waitFor();
  await page.getByText(/no community rewards|in rewards and/).first().waitFor();
  console.log("PASS orders, tokens and rewards come from CKB");

  if (holding) {
    await page.getByRole("button", { name: "Max" }).click();
    await page.getByRole("button", { name: "Recover to wallet" }).click();
    const dialog = page.locator("dialog[open]");
    await dialog.getByText("Network fee").waitFor();
    assert.match(await dialog.innerText(), /You receive[\s\S]*Change in your spendable CKB/);
    await dialog.getByRole("button", { name: "Approve recovery" }).click();
    await page.getByText("You declined the request in your wallet. Nothing was sent.").first().waitFor();
    assert.equal(await page.evaluate(() => window.signRequests), 1);
    console.log("PASS the withdrawal is built and reaches the wallet");
  }

  // A signed recovery that no node has yet is sent again, then followed to its confirmation without a press.
  const { script } = await ccc.Address.fromString(owner, new ccc.ClientPublicTestnet());
  const genesis = "0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606", key = `brant.exchange.direct.${genesis}.${script.hash()}`;
  const settled = "0x6b9bc93207f9263bc006e49dc7dcc3cd4bc5992f2918cd1da12a24d326e73fed";
  let hidden = true, sent = 0;
  await context.route(/testnet\.ckb(app)?\.dev/, async route => {
    const body = route.request().postDataJSON(), calls = [body].flat();
    if (!hidden && !calls.some(call => call.method === "send_transaction")) return route.continue();
    const reply = calls.some(call => call.method === "send_transaction") ? undefined : [await (await route.fetch()).json()].flat();
    const rows = calls.map(call => {
      if (call.method === "send_transaction") { sent++; hidden = false; return { jsonrpc: "2.0", id: call.id, result: settled }; }
      if (call.method === "get_transaction" && call.params[0] === settled) return { jsonrpc: "2.0", id: call.id, result: { transaction: null, tx_status: { status: "unknown", block_hash: null } } };
      return reply.find(row => row.id === call.id);
    });
    await route.fulfill({ json: Array.isArray(body) ? rows : rows[0], headers: { "access-control-allow-origin": "*" } });
  });
  await page.evaluate(([at, txHash]) => localStorage.setItem(at, JSON.stringify({ txHash, signed: { inputs: [] }, done: "Order recovered." })), [key, settled]);
  await page.reload();
  await page.getByText("Your recovery is confirming on CKB").waitFor();
  await page.getByText("Order recovered. Confirmed on CKB.").waitFor({ timeout: 60_000 });
  assert.equal(sent, 1);
  assert.equal(await page.evaluate(at => localStorage.getItem(at), key), null);
  console.log("PASS a lost recovery is sent again and confirms by itself");
  assert.deepEqual(answered, []);
  }
} finally {
  await browser.close();
  if (server.exitCode === null && server.signalCode === null) { server.kill(); await once(server, "exit"); }
  await rm(folder, { recursive: true, force: true }).catch(() => {});
}
