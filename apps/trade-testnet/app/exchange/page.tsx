import { notFound } from "next/navigation";
import { exchangeMode, openExchange } from "../../lib/v2-engine/exchange-server";
import ExchangeApp from "./exchange-app";
import "./exchange.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Brant Exchange" };

export default async function ExchangePage() {
  if (!exchangeMode()) notFound();
  try {
    const { manifest, directRpc, preparationOnly } = await openExchange();
    return <ExchangeApp manifest={manifest} directRpc={directRpc} preparationOnly={preparationOnly}
      fixtureEnabled={!preparationOnly && process.env.BRANT_P23_BROWSER_FIXTURE === "1"} />;
  } catch {
    return <main className="exchange-app"><h1>Exchange unavailable</h1><p>The configured chain and publication could not be verified.</p></main>;
  }
}
