import { ccc } from "@ckb-ccc/core";
import { exchangeOutPoint } from "../../../lib/v2-engine/exchange-manifest";
import { allowExchangeRequest, openExchange, withExchangeJournal } from "../../../lib/v2-engine/exchange-server";
import { discoverFundedDepth } from "../../../lib/v2-engine/funded-order-recovery";
import { discoverMakerVaultDepth } from "../../../lib/v2-engine/maker-vault";
import { exchangeToken, prepareExchangeSweep } from "../../../lib/v2-engine/exchange-sweep";
import { featuredMarkets } from "../../../lib/v2-engine/exchange-warmup";
import { marketView, readHoldings, readMarket, readWalletTokens } from "../../../lib/v2-engine/exchange-view";
import { exchangeCatalog, exchangeMarketIdentity, type ExchangeMarket } from "../../../lib/v2-engine/exchange-catalog";
import { prepareExchangeOperation, recoverExchangeLaunch } from "../../../lib/v2-engine/exchange-operations";
import { exchangeBook as book, exchangeHash, exchangeQuantity as quantity, exchangeSide as side, parseExchangeOperation } from "../../../lib/v2-engine/exchange-request";
import { localExchangeProof } from "../../../lib/v2-engine/exchange-prover";
import { chainActivity } from "../../../lib/v2-engine/exchange-activity";
import { discoverExchangeFunding } from "../../../lib/v2-engine/exchange-funding";
import { fundedTokenAmount } from "../../../lib/v2-engine/funded-orders";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const enabled = allowExchangeRequest;
const reviewSession = (value: unknown) => {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^[0-9a-f-]{36}$/.test(value)) throw Error("Invalid trading session");
  return value;
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data, (_, value) =>
  typeof value === "bigint" ? value.toString() : value), { status, headers: {
  "Content-Type": "application/json", "Cache-Control": "no-store",
} });

export async function GET(request: Request) {
  if (!enabled(request)) return new Response(null, { status: 404 });
  try {
    const { manifest } = await openExchange();
    return json({ manifest });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Exchange is unavailable" }, 503);
  }
}

export async function POST(request: Request) {
  if (!enabled(request)) return new Response(null, { status: 404 });
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return json({ error: "Expected JSON" }, 415);
  try {
    const exchange = await openExchange();
    const { manifest, rpc } = exchange;
    const body = await request.json();
    if (exchange.preparationOnly && body.action === "submit") return json({ error: "Pudge submission is closed during publication preparation" }, 403);
    if (body.action === "catalog" || body.action === "import" || body.action === "community" || body.action === "bookHistory") {
      return json(await withExchangeJournal<unknown>(exchange, (_, db) => {
        const catalog = exchangeCatalog(db, rpc, manifest);
        if (body.action === "catalog") return (async () => {
          await featuredMarkets(catalog, manifest.chain);
          return catalog.list();
        })();
        if (body.action === "import") return catalog.import(exchangeOutPoint(body.source), exchangeMarketIdentity(body));
        if (body.action === "bookHistory") return catalog.bookHistory(exchangeHash(body.market));
        if (!Number.isSafeInteger(body.from) || !Number.isSafeInteger(body.to) || body.to <= body.from) throw Error("Choose a valid campaign window");
        return catalog.community(body.beneficiary === undefined ? undefined : exchangeHash(body.beneficiary), body.from, body.to,
          body.registration === undefined ? undefined : exchangeOutPoint(body.registration));
      }));
    }
    if (body.action === "market" || body.action === "markets" || body.action === "holdings") {
      return json(await withExchangeJournal<unknown>(exchange, async (journal, db) => {
        const catalog = exchangeCatalog(db, rpc, manifest);
        await featuredMarkets(catalog, manifest.chain);
        // A refresh can outlive this request, so it opens its own database handle.
        const view = (market: ExchangeMarket, fresh = false) => marketView(manifest.genesis + market.id, () =>
          withExchangeJournal(exchange, (_, own) => readMarket(rpc, manifest, own, market)), fresh);
        if (body.action === "market") {
          const market = catalog.get(exchangeHash(body.id));
          if (!market) throw Error("This market is not listed");
          return view(market, body.fresh === true);
        }
        const markets = await catalog.list();
        if (body.action === "holdings") {
          const owner = ccc.Script.from(body.owner);
          return readHoldings(rpc, manifest, markets, owner, journal.submittedPoints(owner.hash()), market => view(market, body.fresh === true));
        }
        return Promise.all(markets.map(market => view(market).then(({ asks, bids, executions, ...summary }) =>
          ({ ...summary, askLevels: asks.length, bidLevels: bids.length, lastTradeAt: executions.at(-1)?.timestampMs }),
        error => ({ market, error: error instanceof Error ? error.message : "Market unavailable" }))));
      }));
    }
    if (body.action === "walletTokens") {
      const held = await readWalletTokens(rpc, manifest, ccc.Script.from(body.owner));
      return json(await withExchangeJournal(exchange, async (_, db) => {
        const catalog = exchangeCatalog(db, rpc, manifest);
        return held.map(token => ({ ...token, listed: catalog.get(token.id)?.symbol }));
      }));
    }
    if (body.action === "launchState") {
      const state = await recoverExchangeLaunch(rpc, manifest, { initialization: exchangeHash(body.initialization),
        collectorFees: body.collectorFees === true });
      const position = body.owner ? state.positions.find(row => row.owner_lock_hash === exchangeHash(body.owner)) : undefined;
      return json({ inventory: state.inventory, reserve: state.reserve, position, terms: state.terms,
        volume: state.volume, executions: state.executions });
    }
    if (body.action === "walletBalance") {
      const owner = ccc.Script.from(body.owner);
      const asset = body.type ? ccc.Script.from(body.type) : undefined;
      if (asset) exchangeToken(manifest, asset);
      return json(await withExchangeJournal(exchange, async journal => {
        let capacity = 0n, tokens = 0n;
        for await (const cell of discoverExchangeFunding(rpc, { genesis: manifest.genesis, owner, asset,
          blocked: journal.submittedPoints(owner.hash()),protectedCodes:manifest.codes })) {
          if (cell.type) tokens += fundedTokenAmount(cell);
          else capacity += cell.capacity;
        }
        return { capacity, tokens };
      }));
    }
    if (body.action === "operation") {
      const operation = parseExchangeOperation(body.operation);
      const label = operation.action === "launch" ? exchangeMarketIdentity(body.label) : undefined;
      const owner = ccc.Script.from(body.owner);
      return json(await withExchangeJournal(exchange, async (journal, db) => {
        const session = reviewSession(body.session);
        const holds = session ? journal.collectorHolds(owner.hash(), session) : undefined;
        const reviewed = await prepareExchangeOperation(rpc, manifest, operation, { owner, joyWitnessBytes: body.joyWitnessBytes,
          walletBlocked: journal.walletPoints(owner.hash(), session), walletHeld: session ? journal.submittedPoints(owner.hash()) : undefined,
          collectorBlocked: holds?.submitted ?? journal.busyShards(), collectorAvoid: holds?.held, prove: localExchangeProof });
        const { review, feeRate, shards, ...details } = reviewed;
        const described = operation.action === "launch" ? review.tx.outputs[0].type?.hash() :
          operation.action === "post" || operation.action === "exit" ? operation.type.hash() :
          operation.action === "curveTrade" ? ccc.Script.from(review.inputs[0].type!).hash() :
          operation.action === "withdraw" ? ccc.Script.from(review.inputs[0].type!).hash() : undefined;
        const booking = journal.reserve(review, owner, feeRate, shards, session ? { session, detail: {
          action: operation.action, side: operation.action === "curveTrade" ? operation.side : undefined, market: described,
          quantity: details.quantity, gross: details.gross, released: details.released, deposited: details.deposited,
          symbol: label?.symbol, name: label?.name } } : undefined);
        const catalog = exchangeCatalog(db, rpc, manifest);
        const point = { txHash: booking.txHash, index: "0x0" };
        if (operation.action === "launch" && label) catalog.launch(point, review.tx.outputs[0].type!, label, operation.collectorFees, booking.id);
        if (operation.action === "curveTrade" && details.attribution) {
          const type = ccc.Script.from(review.inputs[0].type!);
          catalog.attribute({ txHash: booking.txHash, beneficiary: details.attribution.beneficiary, market: type.hash(),
            trader: owner.hash(), volume: details.gross });
        }
        return { ...booking, ...details, owner, inputs: review.inputs, point };
      }));
    }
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
      return json(await withExchangeJournal(exchange, async (journal, db) => {
        const owner = ccc.Script.from(body.owner);
        const review = await prepareExchangeSweep(rpc, manifest, journal, {
          book: selected, type, owner, side: direction, fills, joyWitnessBytes: body.joyWitnessBytes,
          referral: body.referral === undefined ? undefined : exchangeOutPoint(body.referral),
          context: body.session === undefined ? undefined : { session: reviewSession(body.session),
            detail: { action: "sweep", side: direction === "ask" ? "buy" : "sell", market: type.hash() } },
        });
        const catalog = exchangeCatalog(db, rpc, manifest);
        catalog.bookTrade({ txHash: review.txHash, market: type.hash(), gross: review.gross, amount: review.quantity,
          side: direction === "ask" ? "buy" : "sell" });
        if (review.attribution) catalog.attribute({ txHash: review.txHash,
          beneficiary: review.attribution.beneficiary, market: type.hash(), trader: owner.hash(), volume: review.gross });
        return review;
      }));
    }
    if (body.action === "recover") {
      if (typeof body.owner !== "string" || !/^0x[0-9a-f]{64}$/.test(body.owner)) throw Error("Invalid wallet identity");
      return json(await withExchangeJournal(exchange, journal => journal.recover(body.owner)));
    }
    if (body.action === "activity") {
      const hash = exchangeHash(body.owner), script = body.script === undefined ? undefined : ccc.Script.from(body.script);
      if (script && script.hash() !== hash) throw Error("Invalid wallet identity");
      // The chain is the record. Brant's own journal adds the amounts it quoted.
      const chain = script ? await chainActivity(rpc, manifest, script).catch(() => []) : [];
      const entries = await withExchangeJournal(exchange, journal => {
        const listed = journal.activity(hash), seen = new Set(listed.map(entry => entry.txHash));
        const settled = chain.filter(row => !seen.has(row.txHash)).map(row => journal.settle(hash, row.txHash)).some(Boolean);
        return settled ? journal.activity(hash) : listed;
      });
      const recorded = new Set(entries.map(entry => entry.txHash));
      const direct = chain.filter(row => !recorded.has(row.txHash) && row.detail).map(row => ({ id: row.txHash, txHash: row.txHash,
        state: "confirmed", message: "", settledAt: row.settledAt, detail: { ...row.detail, direct: true } }));
      // A review is created when its quote is. People look for the time it settled.
      const listed = await Promise.all(entries.map(async entry => {
        if (entry.state !== "confirmed") return entry;
        try {
          const receipt = await exchange.rpc("get_transaction", [entry.txHash, "0x1"]);
          const header = await exchange.rpc("get_header", [receipt.tx_status.block_hash]);
          return { ...entry, settledAt: Number(BigInt(header.timestamp)) };
        } catch { return entry; }
      }));
      const time = (entry: { settledAt?: number; createdAt?: number }) => entry.settledAt ?? entry.createdAt ?? 0;
      return json([...listed, ...direct].sort((a, b) => time(b) - time(a)));
    }
    if (typeof body.id !== "string" || !/^[0-9a-f-]{36}$/.test(body.id)) throw Error("Invalid exchange review");
    if (body.action === "status") return json(await withExchangeJournal(exchange, journal => journal.status(body.id)));
    if (body.action === "ready") return json(await withExchangeJournal(exchange, journal => journal.ready(body.id)));
    if (body.action === "release") return json(await withExchangeJournal(exchange, journal => journal.release(body.id)));
    if (body.action === "submit") return json(await withExchangeJournal(exchange, journal => journal.submit(body.id, body.signed)));
    return json({ error: "Unknown exchange action" }, 400);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Exchange operation failed" }, 409);
  }
}
