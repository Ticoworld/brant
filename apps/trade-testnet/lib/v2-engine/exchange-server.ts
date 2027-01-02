import { mkdir, readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { dirname, isAbsolute } from "node:path";
import { parseExchangeManifest, verifyExchangeManifest } from "./exchange-manifest.ts";
import { exchangeReviewJournal } from "./exchange-review-journal.ts";
import { batchedRpc, cachedChainReader, withDeadline } from "./exchange-chain.ts";
import type { FundedRpc } from "./funded-order-recovery.ts";
import { localRequest } from "../r7-local-request.ts";

const pudgeRpc = "https://testnet.ckb.dev/";
const pudgeReadFallback = "https://testnet.ckbapp.dev/";
const manifestFresh = 120_000, manifestUsable = 900_000;
type Manifest = Awaited<ReturnType<typeof verifyExchangeManifest>>;
type PudgeRuntime = { node: FundedRpc; rpc: FundedRpc;
  verified?: { config: string; manifest?: Manifest; at: number; pending?: Promise<Manifest> } };
// Next.js bundles each route separately. They share one view of the chain.
const shared = globalThis as typeof globalThis & { brantPudgeRuntime?: PudgeRuntime };

async function pudgeTransport(calls: { method: string; params: unknown[] }[]) {
  const single = calls.length === 1;
  const body = calls.map(({ method, params }, id) => ({ jsonrpc: "2.0", id, method, params }));
  const query = (url: string) => withDeadline(15_000, async signal => {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(single ? body[0] : body), cache: "no-store", redirect: "error", signal });
    return { ok: response.ok, status: response.status, reply: response.ok ? await response.json() : undefined };
  });
  const retry = calls.every(call => call.method !== "send_transaction");
  let response = await query(pudgeRpc).catch(error => { if (!retry) throw error; return undefined; });
  if (retry && (!response || response.status === 429 || response.status >= 500)) {
    try { response = await query(pudgeReadFallback); }
    catch { throw Error("Pudge is not responding. Try again in a moment."); }
  }
  if (!response?.ok) throw Error("The configured CKB node is unavailable");
  const { reply } = response;
  const replies = new Map((single ? [reply] : Array.isArray(reply) ? reply : []).map(row => [Number(row.id), row]));
  return calls.map((_, id) => {
    const row = replies.get(id);
    return !row ? { error: "no reply" } : row.error ? { error: String(row.error.message) } : { result: row.result };
  });
}

function pudgeRuntime() {
  if (!shared.brantPudgeRuntime) {
    const node = batchedRpc(pudgeTransport);
    shared.brantPudgeRuntime = { node, rpc: cachedChainReader(node, { tipAgeMs: 3_000, pollMs: 1_500 }) };
  }
  return shared.brantPudgeRuntime;
}

/** Public Pudge reads for routes that need no exchange manifest. */
export const publicPudgeNode: FundedRpc = (method, params) => pudgeRuntime().node(method, params);

/** Contract cells are large and immutable while live. Reuse a recent check and
 * renew it in the background, so a renewal never delays a trade. */
async function verifiedPudgeManifest(runtime: PudgeRuntime, config: string) {
  if (runtime.verified?.config !== config) runtime.verified = { config, at: 0 };
  const saved = runtime.verified, age = Date.now() - saved.at;
  if (saved.manifest && age < manifestFresh) return saved.manifest;
  saved.pending ??= verifyExchangeManifest(runtime.node, parseExchangeManifest(JSON.parse(config), "pudge"))
    .then(manifest => { saved.manifest = manifest; saved.at = Date.now(); return manifest; })
    .finally(() => { saved.pending = undefined; });
  if (saved.manifest && age < manifestUsable) {
    saved.pending.catch(() => {});
    return saved.manifest;
  }
  return saved.pending;
}

export function exchangeMode() {
  const isolated = process.env.BRANT_P23_ISOLATED === "1";
  const pudge = process.env.BRANT_P24_PUDGE === "1";
  if (isolated === pudge) return undefined;
  return pudge ? "pudge" : "isolated";
}

export async function pudgeExchangeUiConfig(){
  if(exchangeMode()!=="pudge")throw Error("Pudge exchange is not configured");
  const path=process.env.BRANT_P24_MANIFEST;
  const config=process.env.BRANT_P24_MANIFEST_JSON??(path?await readFile(path,"utf8"):undefined);
  if(!config)throw Error("Pudge manifest is missing");
  return {manifest:parseExchangeManifest(JSON.parse(config),"pudge"),directRpc:pudgeRpc,fallbackRpc:pudgeReadFallback,
    preparationOnly:process.env.BRANT_P24_ENABLE_SUBMISSION!=="1"};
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
  if (publicPudge) {
    const runtime = pudgeRuntime();
    const config = manifestJson ?? await readFile(manifestPath!, "utf8");
    const manifest = await verifiedPudgeManifest(runtime, config);
    await mkdir(dirname(journalPath), { recursive: true });
    const guarded = (rpc: FundedRpc): FundedRpc => preparationOnly ? async (method, params) => {
      if (method === "send_transaction") throw Error("Pudge submission is closed during publication preparation");
      return rpc(method, params);
    } : rpc;
    return { manifest, rpc: guarded(runtime.rpc), node: guarded(runtime.node), journalPath, directRpc: address, preparationOnly };
  }
  const rpc: FundedRpc = async (method, params = []) => {
    const response = await fetch(target, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw Error("The configured CKB node is unavailable");
    const reply = await response.json();
    if (reply.error) throw Error(`${method}: ${reply.error.message}`);
    return reply.result;
  };
  const manifest = await verifyExchangeManifest(rpc, parseExchangeManifest(JSON.parse(manifestJson ?? await readFile(manifestPath!, "utf8")), mode));
  return { manifest, rpc, node: rpc, journalPath, directRpc: address, preparationOnly };
}

export async function withExchangeJournal<T>(exchange: Awaited<ReturnType<typeof openExchange>>,
  run: (journal: ReturnType<typeof exchangeReviewJournal>, db: DatabaseSync) => Promise<T> | T) {
  const db = new DatabaseSync(exchange.journalPath);
  try {
    return await run(exchangeReviewJournal(db, exchange.node, exchange.manifest.genesis), db);
  } finally {
    db.close();
  }
}
