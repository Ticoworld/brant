import { ccc } from "@ckb-ccc/core";
import { localRequest } from "../../../lib/r7-local-request";
import { exchangeOutPoint, type ExchangeBook } from "../../../lib/v2-engine/exchange-manifest";
import { openIsolatedExchange, withExchangeJournal } from "../../../lib/v2-engine/exchange-server";
import { discoverFundedDepth } from "../../../lib/v2-engine/funded-order-recovery";
import { discoverMakerVaultDepth } from "../../../lib/v2-engine/maker-vault";
import { exchangeToken, prepareExchangeSweep } from "../../../lib/v2-engine/exchange-sweep";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const enabled = (request: Request) => process.env.BRANT_P23_ISOLATED === "1" && localRequest(request);
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data, (_, value) =>
  typeof value === "bigint" ? value.toString() : value), { status, headers: {
  "Content-Type": "application/json", "Cache-Control": "no-store",
} });

function book(value: unknown): ExchangeBook {
  if (value !== "standalone" && value !== "standaloneFee" && value !== "vault" && value !== "vaultFee") throw Error("Choose an exchange book");
  return value;
}

function side(value: unknown): "ask" | "bid" {
  if (value !== "ask" && value !== "bid") throw Error("Choose a buy or a sell");
  return value;
}

function quantity(value: unknown) {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,38}$/.test(value) || BigInt(value) >= 1n << 128n) {
    throw Error("Quantity must fit a positive CKB token amount");
  }
  return BigInt(value);
}

export async function GET(request: Request) {
  if (!enabled(request)) return new Response(null, { status: 404 });
  try {
    const { manifest } = await openIsolatedExchange();
    return json({ manifest });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Exchange is unavailable" }, 503);
  }
}

export async function POST(request: Request) {
  if (!enabled(request)) return new Response(null, { status: 404 });
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return json({ error: "Expected JSON" }, 415);
  try {
    const exchange = await openIsolatedExchange();
    const { manifest, rpc } = exchange;
    const body = await request.json();
    if (body.action === "depth" || body.action === "sweep") {
      const selected = book(body.book), direction = side(body.side);
      const type = ccc.Script.from(body.type);
      exchangeToken(manifest, type);
      if (body.action === "depth") {
        const query = { genesis: manifest.genesis, codeHash: manifest.codes[selected].codeHash, type, side: direction,
          cursor: typeof body.cursor === "string" ? body.cursor : undefined,
          quantity: body.quantity === undefined ? undefined : quantity(body.quantity) };
        if (selected === "vault" || selected === "vaultFee") {
          return json(await discoverMakerVaultDepth(rpc, { ...query, collectorFees: selected === "vaultFee" }));
        }
        return json(await discoverFundedDepth(rpc, { ...query, compact: true }));
      }
      if (!Array.isArray(body.fills)) throw Error("Choose at least one price level");
      const fills = body.fills.map((fill: { root: unknown; outPoint: unknown; positions: unknown }) => {
        if (!Array.isArray(fill?.positions)) throw Error("Missing fill quantities");
        return { root: exchangeOutPoint(fill.root), outPoint: exchangeOutPoint(fill.outPoint),
          positions: fill.positions.map((row: { position: unknown; quantity: unknown }) => {
            if (typeof row.position !== "number" || !Number.isSafeInteger(row.position) || row.position < 0) throw Error("Invalid price level");
            return { position: row.position, quantity: quantity(row.quantity) };
          }) };
      });
      return json(await withExchangeJournal(exchange, journal => prepareExchangeSweep(rpc, manifest, journal, {
        book: selected, type, owner: ccc.Script.from(body.owner), side: direction, fills,
        joyWitnessBytes: body.joyWitnessBytes,
        referral: body.referral === undefined ? undefined : exchangeOutPoint(body.referral),
      })));
    }
    if (body.action === "recover") {
      if (typeof body.owner !== "string" || !/^0x[0-9a-f]{64}$/.test(body.owner)) throw Error("Invalid wallet identity");
      return json(await withExchangeJournal(exchange, journal => journal.recover(body.owner)));
    }
    if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/.test(body.id)) throw Error("Invalid exchange review");
    if (body.action === "status") return json(await withExchangeJournal(exchange, journal => journal.status(body.id)));
    if (body.action === "release") return json(await withExchangeJournal(exchange, journal => journal.release(body.id)));
    if (body.action === "submit") return json(await withExchangeJournal(exchange, journal => journal.submit(body.id, body.signed)));
    return json({ error: "Unknown exchange action" }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Exchange operation failed" }, 409);
  }
}
