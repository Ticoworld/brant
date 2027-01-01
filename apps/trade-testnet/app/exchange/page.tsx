import { notFound, redirect } from "next/navigation";
import { exchangeMode, openExchange } from "../../lib/v2-engine/exchange-server";
import ExchangeApp from "./exchange-app";
import "./exchange.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Brant Exchange" };

export default async function ExchangePage({searchParams}:{searchParams:Promise<{ref?:string}>}) {
  const mode = exchangeMode();
  if (!mode) notFound();
  if (mode === "pudge") {
    const {ref}=await searchParams;
    redirect(ref?"/community?ref="+encodeURIComponent(ref):"/");
  }
  try {
    const { manifest, directRpc, preparationOnly } = await openExchange();
    return <ExchangeApp manifest={manifest} directRpc={directRpc} preparationOnly={preparationOnly}
      fixtureEnabled={mode === "isolated" && process.env.BRANT_P23_BROWSER_FIXTURE === "1"} />;
  } catch {
    return <main className="exchange-app"><h1>Exchange unavailable</h1><p>The configured chain and publication could not be verified.</p></main>;
  }
}
