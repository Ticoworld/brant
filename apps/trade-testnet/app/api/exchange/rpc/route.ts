import { localRequest } from "../../../../lib/r7-local-request";
import { openIsolatedExchange } from "../../../../lib/v2-engine/exchange-server";

export const runtime = "nodejs";
const readMethods = new Set(["get_block_hash", "get_block", "get_block_by_number", "get_header", "get_header_by_number",
  "get_tip_header", "get_tip_block_number", "get_indexer_tip", "get_blockchain_info", "get_consensus", "get_live_cell",
  "get_cells", "get_transactions", "get_transaction", "tx_pool_info", "get_raw_tx_pool", "estimate_cycles"]);

export async function POST(request: Request) {
  if (process.env.BRANT_P23_ISOLATED !== "1" || !localRequest(request)) return new Response(null, { status: 404 });
  try {
    const { rpc } = await openIsolatedExchange();
    const payload = await request.json();
    async function call(input: { method?: string; params?: unknown[]; id?: unknown }) {
      const { id, method, params } = input ?? {};
      try {
        if (!method || !readMethods.has(method) || (params !== undefined && !Array.isArray(params))) throw Error("Unsupported local read");
        return { jsonrpc: "2.0", id, result: await rpc(method, params) };
      } catch (error) {
        return { jsonrpc: "2.0", id, error: { code: -32000, message: error instanceof Error ? error.message : "CKB read failed" } };
      }
    }
    return Response.json(Array.isArray(payload) ? await Promise.all(payload.map(call)) : await call(payload), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
}
