import { exchangeCatalog, exchangeMarketIdentity } from "./exchange-catalog.ts";
import { exchangeOutPoint } from "./exchange-manifest.ts";
import { openExchange, withExchangeJournal } from "./exchange-server.ts";
import { marketView, readMarket } from "./exchange-view.ts";

/** Markets configured for this deployment join the catalog the first time it is read. */
export const featuredMarkets = async (catalog: ReturnType<typeof exchangeCatalog>, chain: string) => {
  if (chain !== "ckb_testnet" || !process.env.BRANT_P24_FEATURED_MARKETS) return;
  for (const item of JSON.parse(process.env.BRANT_P24_FEATURED_MARKETS)) {
    await catalog.seed({ source: exchangeOutPoint(item.source), label: exchangeMarketIdentity(item), launch: item.launch === true });
  }
};

/** Recover every listed market once at boot so the first visitor does not wait for it.
 * Failures are harmless: each page reads the chain itself when nothing is ready. */
export async function warmExchange() {
  const started = Date.now();
  const report = (name: string) => (error: unknown) =>
    console.warn(`${name} warm-up skipped`, error instanceof Error ? error.message : error);
  await Promise.all([
    (async () => {
      const exchange = await openExchange();
      const { manifest, rpc } = exchange;
      const markets = await withExchangeJournal(exchange, async (_, db) => {
        const catalog = exchangeCatalog(db, rpc, manifest);
        await featuredMarkets(catalog, manifest.chain);
        return catalog.list();
      });
      await Promise.all(markets.map(market => marketView(manifest.genesis + market.id, () =>
        withExchangeJournal(exchange, (_, db) => readMarket(rpc, manifest, db, market)))));
      console.log(`Exchange ready with ${markets.length} markets in ${Date.now() - started} ms`);
    })().catch(report("Exchange")),
    (async () => {
      const { getPudgeMarketData } = await import("../pudge-market-service.ts");
      await getPudgeMarketData();
      console.log(`RVK market ready in ${Date.now() - started} ms`);
    })().catch(report("RVK")),
  ]);
}
