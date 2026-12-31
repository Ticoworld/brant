import { notFound } from "next/navigation";
import { openIsolatedExchange } from "../../lib/v2-engine/exchange-server";
import ExchangeApp from "./exchange-app";
import "./exchange.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Brant Exchange" };

export default async function ExchangePage() {
  if (process.env.BRANT_P23_ISOLATED !== "1") notFound();
  try {
    const { manifest } = await openIsolatedExchange();
    return <ExchangeApp manifest={manifest} directRpc={process.env.BRANT_P23_RPC!}
      fixtureEnabled={process.env.BRANT_P23_BROWSER_FIXTURE === "1"} />;
  } catch {
    return <main className="exchange-app"><h1>Exchange unavailable</h1><p>Check that the isolated CKB node is running and reload this page.</p></main>;
  }
}
