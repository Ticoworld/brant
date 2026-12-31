import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { parseExchangeManifest, verifyExchangeManifest } from "./exchange-manifest.ts";
import { exchangeReviewJournal } from "./exchange-review-journal.ts";
import type { FundedRpc } from "./funded-order-recovery.ts";

export async function openIsolatedExchange() {
  const { BRANT_P23_MANIFEST: manifestPath, BRANT_P23_RPC: address, BRANT_P23_JOURNAL: journalPath } = process.env;
  if (!manifestPath || !address || !journalPath) throw Error("The isolated exchange configuration is incomplete");
  const target = new URL(address);
  if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || !target.port || target.username || target.password ||
      target.pathname !== "/" || target.search || target.hash) throw Error("The isolated exchange requires a loopback CKB node");
  const rpc: FundedRpc = async (method, params = []) => {
    const response = await fetch(target, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), cache: "no-store", redirect: "error",
      signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw Error("The isolated CKB node is unavailable");
    const reply = await response.json();
    if (reply.error) throw Error(`${method}: ${reply.error.message}`);
    return reply.result;
  };
  const manifest = await verifyExchangeManifest(rpc, parseExchangeManifest(JSON.parse(await readFile(manifestPath, "utf8"))));
  return { manifest, rpc, journalPath };
}

export async function withExchangeJournal<T>(exchange: Awaited<ReturnType<typeof openIsolatedExchange>>,
  run: (journal: ReturnType<typeof exchangeReviewJournal>, db: DatabaseSync) => Promise<T> | T) {
  const db = new DatabaseSync(exchange.journalPath);
  try {
    return await run(exchangeReviewJournal(db, exchange.rpc, exchange.manifest.genesis), db);
  } finally {
    db.close();
  }
}
