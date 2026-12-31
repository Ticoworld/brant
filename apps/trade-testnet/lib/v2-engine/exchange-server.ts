import { mkdir, readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { dirname, isAbsolute } from "node:path";
import { parseExchangeManifest, verifyExchangeManifest } from "./exchange-manifest.ts";
import { exchangeReviewJournal } from "./exchange-review-journal.ts";
import type { FundedRpc } from "./funded-order-recovery.ts";
import { localRequest } from "../r7-local-request.ts";

const pudgeRpc = "https://testnet.ckb.dev/";
let verified: { config: string; until: number; pending: ReturnType<typeof verifyExchangeManifest> } | undefined;

export function exchangeMode() {
  const isolated = process.env.BRANT_P23_ISOLATED === "1";
  const pudge = process.env.BRANT_P24_PUDGE === "1";
  if (isolated === pudge) return undefined;
  return pudge ? "pudge" : "isolated";
}

export function allowExchangeRequest(request: Request) {
  const mode = exchangeMode();
  if (mode === "isolated") return localRequest(request);
  const expected = process.env.BRANT_P24_ORIGIN;
  if (mode !== "pudge" || !expected || !/^https:\/\/[a-z0-9.-]+$/.test(expected)) return false;
  const incoming = new URL(request.url);
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  return (host ?? incoming.host) === new URL(expected).host &&
    (request.method === "GET" ? !origin || origin === expected : origin === expected) &&
    (!site || site === "same-origin" || (request.method === "GET" && site === "none"));
}

export async function openExchange() {
  const mode = exchangeMode();
  if (!mode) throw Error("Choose one exchange runtime profile");
  const publicPudge = mode === "pudge";
  const manifestPath = publicPudge ? process.env.BRANT_P24_MANIFEST : process.env.BRANT_P23_MANIFEST;
  const manifestJson = publicPudge ? process.env.BRANT_P24_MANIFEST_JSON : undefined;
  const journalPath = publicPudge ? process.env.BRANT_P24_JOURNAL : process.env.BRANT_P23_JOURNAL;
  const address = publicPudge ? pudgeRpc : process.env.BRANT_P23_RPC;
  const preparationOnly = publicPudge && process.env.BRANT_P24_ENABLE_SUBMISSION !== "1";
  if ((!manifestPath && !manifestJson) || !address || !journalPath || (publicPudge && !isAbsolute(journalPath))) {
    throw Error("The exchange configuration is incomplete");
  }
  const target = new URL(address);
  if (!publicPudge && (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || !target.port || target.username || target.password ||
      target.pathname !== "/" || target.search || target.hash)) throw Error("The isolated exchange requires a loopback CKB node");
  const rpc: FundedRpc = async (method, params = []) => {
    if (preparationOnly && method === "send_transaction") throw Error("Pudge submission is closed during publication preparation");
    const response = await fetch(target, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw Error("The configured CKB node is unavailable");
    const reply = await response.json();
    if (reply.error) throw Error(`${method}: ${reply.error.message}`);
    return reply.result;
  };
  const config = manifestJson ?? await readFile(manifestPath!, "utf8");
  if (!publicPudge) {
    const manifest = await verifyExchangeManifest(rpc, parseExchangeManifest(JSON.parse(config), mode));
    return { manifest, rpc, journalPath, directRpc: address, preparationOnly };
  }
  if (verified?.config !== config || verified.until <= Date.now()) {
    const pending = verifyExchangeManifest(rpc, parseExchangeManifest(JSON.parse(config), mode));
    verified = { config, until: Date.now() + 30_000, pending };
    void pending.catch(() => { if (verified?.pending === pending) verified = undefined; });
  }
  const manifest = await verified.pending;
  await mkdir(dirname(journalPath), { recursive: true });
  return { manifest, rpc, journalPath, directRpc: address, preparationOnly };
}

export async function withExchangeJournal<T>(exchange: Awaited<ReturnType<typeof openExchange>>,
  run: (journal: ReturnType<typeof exchangeReviewJournal>, db: DatabaseSync) => Promise<T> | T) {
  const db = new DatabaseSync(exchange.journalPath);
  try {
    return await run(exchangeReviewJournal(db, exchange.rpc, exchange.manifest.genesis), db);
  } finally {
    db.close();
  }
}
