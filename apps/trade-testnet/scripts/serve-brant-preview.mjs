/** Serve the production build on this computer against live Pudge.
 * Usage: node scripts/serve-brant-preview.mjs [--original-cells] [--submit]
 * The Contract Vault copies are used by default; --original-cells selects the rollback manifest.
 * Set BRANT_P23_SMT_TOOL to the trade-v2-smt-tools binary (a WSL path on Windows).
 * Sending is off unless --submit is given, and a wallet must still approve every transaction. */
import http from "node:http";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const data = process.env.BRANT_PREVIEW_DATA ?? join(process.env.LOCALAPPDATA, "Brant-P2.4");
const original = process.argv.includes("--original-cells"), submit = process.argv.includes("--submit");
const dist = process.env.R7_NEXT_DIST_DIR ?? ".next-product-audit";
const port = Number(process.env.BRANT_PREVIEW_PORT ?? 32202), inner = port - 1;
const host = `127.0.0.1:${port}`, origin = `http://${host}`;
const internalHost = "phase2.local", internalOrigin = `https://${internalHost}`;
const manifest = join(data, original ? "p24-pudge-runtime-manifest.json" : "corrected-books-20270102/runtime-manifest.json");
if (!existsSync(join(dist, "BUILD_ID"))) throw Error("Build the app first with npm run build");
if (!process.env.BRANT_P23_SMT_TOOL) throw Error("Set BRANT_P23_SMT_TOOL to the trade-v2-smt-tools binary");
if (!existsSync(manifest)) throw Error("The verified Pudge manifest is missing");
const journal = join(data, "product-audit-qa");
mkdirSync(journal, { recursive: true });
const seeded = JSON.parse(readFileSync(join(data, "seeded-hosted-browser.json"), "utf8")).catalog;
const names = { ORCH: "Orchard", BPT: "Brant Preview Token" };
const app = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", String(inner)], {
  stdio: "inherit",
  env: {
    ...process.env, R7_NEXT_DIST_DIR: dist, BRANT_P23_ISOLATED: "0", BRANT_P24_PUDGE: "1", BRANT_P24_ORIGIN: internalOrigin,
    BRANT_P24_MANIFEST: manifest, BRANT_P24_JOURNAL: join(journal, "exchange.sqlite"), BRANT_P24_ENABLE_SUBMISSION: submit ? "1" : "0",
    ...(submit ? {} : { BRANT_LAUNCH_WRITES: "0" }),
    BRANT_LEGACY_CONTRACT_VAULT: original ? "0" : "1", BRANT_JQT_PREVIEW: process.env.BRANT_JQT_PREVIEW ?? "1",
    // The earlier market routes check this name against the page origin, as they do on Railway.
    RAILWAY_PUBLIC_DOMAIN: internalHost, BRANT_LAUNCH_PROOF_ORIGIN: internalOrigin,
    BRANT_P24_FEATURED_MARKETS: JSON.stringify(seeded.map(({ symbol, source }) =>
      ({ symbol, source, decimals: 8, launch: symbol === "ORCH", name: names[symbol] ?? symbol }))),
  },
});
// The exchange accepts requests only for its own HTTPS origin. This relay presents that origin to the
// local server and accepts requests only from a page it served itself.
const relay = http.createServer((request, response) => {
  const { headers, method } = request;
  if (headers.host !== host || (headers.origin && headers.origin !== origin) || !["GET", "HEAD", "POST"].includes(method) ||
      (method === "POST" && headers.origin !== origin) ||
      (headers["sec-fetch-site"] && !["same-origin", "none"].includes(headers["sec-fetch-site"]))) {
    response.writeHead(403).end("Only this local Brant origin is permitted.");
    return;
  }
  const forwarded = Object.fromEntries(Object.entries(headers).filter(([key]) => key !== "forwarded" && !key.startsWith("x-forwarded-")));
  forwarded.host = internalHost;
  forwarded["x-real-ip"] = "127.0.0.1";
  if (forwarded.origin) forwarded.origin = internalOrigin;
  const upstream = http.request({ hostname: "127.0.0.1", port: inner, path: request.url, method, headers: forwarded }, reply => {
    const out = { ...reply.headers };
    if (typeof out.location === "string" && out.location.startsWith(`${internalOrigin}/`)) out.location = origin + out.location.slice(internalOrigin.length);
    response.writeHead(reply.statusCode, out);
    reply.pipe(response);
  });
  upstream.on("error", () => { if (!response.headersSent) response.writeHead(502); response.end("Brant is still starting."); });
  request.pipe(upstream);
});
relay.on("error", error => { console.error(error.message); app.kill(); process.exitCode = 1; });
app.on("exit", code => { relay.close(); process.exitCode = code ?? 1; });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => app.kill());
relay.listen(port, "127.0.0.1", () => console.log(`Brant preview: ${origin} (${original ? "original cells" : "Contract Vault copies"}, sending ${submit ? "on" : "off"})`));
