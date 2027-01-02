import { batchedRpc, cachedChainReader, withDeadline } from "./exchange-chain.ts";
import type { FundedRpc } from "./funded-order-recovery.ts";

/** Talk to CKB nodes without Brant. Another node answers when one is unreachable.
 * Sending the same signed transaction to a second node is safe: it has one hash and can confirm once. */
export function directNode(urls: readonly string[], ask: typeof fetch = (...input) => fetch(...input)) {
  const node = batchedRpc(async calls => {
    const body = calls.map(({ method, params }, id) => ({ jsonrpc: "2.0", id, method, params }));
    for (const url of urls) {
      try {
        const reply = await withDeadline(20_000, async signal => {
          const response = await ask(url, { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body.length === 1 ? body[0] : body), cache: "no-store", redirect: "error", signal });
          return response.ok ? await response.json() : undefined;
        });
        const rows = new Map((Array.isArray(reply) ? reply : reply ? [reply] : []).map(row => [Number(row.id), row]));
        if (rows.size !== calls.length) continue;
        return calls.map((_, id) => {
          const row = rows.get(id);
          return row.error ? { error: String(row.error.message) + (row.error.data ? ` ${row.error.data}` : "") } : { result: row.result };
        });
      } catch { /* try the next node */ }
    }
    throw Error("No CKB node responded. Check your connection and try again.");
  });
  return { node, reader: cachedChainReader(node, { tipAgeMs: 3_000 }) };
}

/** The first of these nodes that answers, for wallet code that accepts one address. */
export async function reachableNode(urls: readonly string[]) {
  for (const url of urls) {
    try { await directNode([url]).node("get_tip_header"); return url; } catch { /* try the next node */ }
  }
  throw Error("No CKB node responded. Check your connection and try again.");
}

/** Deliver a signed transaction. A node that already has it is a success. */
export async function sendSigned(rpc: FundedRpc, hash: string, signed: unknown) {
  try {
    if (await rpc("send_transaction", [signed, "passthrough"]) !== hash) throw Error("Unexpected transaction hash");
  } catch (error) {
    if (!/duplicated|already exist/i.test(String(error))) throw error;
  }
}
