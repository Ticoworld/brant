"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useLocale } from "../i18n-provider";
import PreviewChart from "../trader/PreviewChart";
import { fixedCurveBuyWithinBudget, fixedCurveQuote } from "../../lib/v2-engine/fixed-curve";
import { useAccount } from "../trader/account-provider";
import { directExchangeReceipt } from "../../lib/v2-engine/exchange-direct-receipt";
import { Provider, useCcc, useSigner } from "@ckb-ccc/connector-react";
import { ccc } from "@ckb-ccc/core";
import { cccA } from "@ckb-ccc/core/advanced";
import { ExchangeCkbClient } from "../../lib/v2-engine/exchange-client";
import type { ExchangeManifest, ExchangeBook } from "../../lib/v2-engine/exchange-manifest";
import type { ExchangeMarket } from "../../lib/v2-engine/exchange-catalog";
import type { ExchangePoint } from "../../lib/v2-engine/exchange-collectors";
import { exchangeOutPoint, verifyExchangeManifest } from "../../lib/v2-engine/exchange-manifest";
import { signFundedOrderReview } from "../../lib/v2-engine/funded-order-review";
import { qualifyExchangeWallet } from "../../lib/v2-engine/exchange-wallet";
import { bindHostedJoyIdSigner } from "../../lib/v2-engine/isolated-joyid-main-key";
import { pudgeJoyIdCodeHash } from "../../lib/v2-engine/pudge-joyid-candidate";
import { formatTokenAmount, parseTokenAmount } from "../../lib/v2-engine/denomination";
import { exchangeWithdrawalProofRequest, prepareExchangeOperation, recoverExchangeLaunch } from "../../lib/v2-engine/exchange-operations";
import { parseExchangeOperation } from "../../lib/v2-engine/exchange-request";
import { rovekoSignersController } from "../trader/signers";
import type { OrderCell } from "../../lib/v2-engine/funded-orders";

export type ExchangeSurface = "trade" | "launch" | "import" | "maker" | "community" | "recovery" | "activity" | "holdings";
type Config = { manifest: ExchangeManifest; directRpc: string; fixtureEnabled: boolean; preparationOnly?: boolean;
  surface?:ExchangeSurface;initialMarket?:ExchangeMarket;initialCatalog?:ExchangeMarket[] };
type Wallet = { signer: ccc.Signer; owner: ccc.Script; joyWitnessBytes?: number };
type RawTx = ReturnType<typeof cccA.JsonRpcTransformers.transactionFrom>;
type DirectApproval = {txHash:string;signed:RawTx};
type Review = {
  id: string; txHash: string; transaction: RawTx; inputs: (Omit<OrderCell, "capacity"> & { capacity: string })[];
  fee: string; feeRate: string; walletIndex: number; quantity?: string; gross?: string; occupied?: string; returned?: string;
  sponsoredCapacity?: string; deposited?: string; released?: string; collectorClaims?: string; disclosure?: string;
  fees: { total: string; platform: string; community: string }; point?: ExchangePoint;
  accounting?: { walletInput: string; walletOutput: string; occupiedBefore: string; occupied: string; returned: string };
};
type Status = { id: string; txHash: string; state: string; message: string; receipt?: string };
type TradeHistory = {
  volume: string;
  executions: { timestampMs: string; gross: string; amount: string; txHash?:string }[];
};
type LaunchState = TradeHistory & {
  inventory: string; reserve: string; position?: { balance: string };
  terms: { supply: string; linearReserve: string; quadraticReserve: string; capacityFloor:string };
};
type DepthRow = { root: ExchangePoint; outPoint: ExchangePoint; position: number; quantity: string; gross: string; funded?: string };
type DepthEntry = {
  root: ExchangePoint; cell?: { outPoint: ExchangePoint }; outPoint?: ExchangePoint; quantity?: string; gross?: string;
  fundedBook?: { tokens: string; capacity: string }; levels?: { position: number; quantity: string; gross: string }[];
};
type Community = {
  volume: string; activeTraders: number; claimableFees: string; refundableCapacity: string;
  shards: { outPoint: ExchangePoint; fees: string }[]; markets: { id: string; gross: string; curated: boolean }[];
  leaderboard: { trader: string; gross: string }[];
};

type FixtureWallet = {
  owner: ccc.ScriptLike; kind: "secp" | "omni" | "joy"; identity?: string; witnessBytes?: number;
  approve(transaction: RawTx, index: number, inputs: { lock: ccc.ScriptLike; capacity: string; type?: ccc.ScriptLike; data: string }[]): Promise<RawTx>;
};
declare global { interface Window { brantP23Wallet?: FixtureWallet } }

const methods = cccA.JsonRpcTransformers;
const rpcPath = "/api/exchange/rpc";
const emptyExecutions:TradeHistory["executions"]=[];
const tabs = ["Markets", "Launch", "Import", "Maker", "Community", "Recovery"] as const;
type Tab = typeof tabs[number];
const books: { key: ExchangeBook; label: string }[] = [
  { key: "standaloneFee", label: "Orders · 0.30% fee" }, { key: "vaultFee", label: "Vaults · 0.30% fee" },
  { key: "standalone", label: "Orders · no trade fee" }, { key: "vault", label: "Vaults · no trade fee" },
];
const unit = (amount: string | bigint = "0") => formatTokenAmount(BigInt(amount), 8);
const pointText = (point: ExchangePoint) => `${point.txHash}:${BigInt(point.index)}`;
const brief = (hash: string) => hash.length > 24 ? `${hash.slice(0, 12)}…${hash.slice(-8)}` : hash;
const fields = (event: FormEvent<HTMLFormElement>) => new FormData(event.currentTarget);
const str = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

function point(value: string) {
  const [txHash, index, extra] = value.trim().split(":");
  if (extra !== undefined || !index || !/^(?:0x[0-9a-f]+|[0-9]+)$/.test(index)) throw Error("Use a transaction ID followed by its output number");
  return exchangeOutPoint({ txHash, index: ccc.numToHex(BigInt(index)) });
}

async function api<T>(input: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/exchange", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input), cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "The exchange is temporarily unavailable");
  return result;
}

function nativeRpc(url: string) {
  return async (method: string, params: unknown[] = []) => {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), cache: "no-store", redirect: "error" });
    if (!response.ok) throw Error("The local CKB node did not respond");
    const result = await response.json();
    if (result.error) throw Error(result.error.message);
    return result.result;
  };
}

function rawReview(review: Review) {
  return { tx: ccc.Transaction.from(methods.transactionTo(review.transaction)), fee: BigInt(review.fee), walletIndex: review.walletIndex,
    inputs: review.inputs.map(cell => ({ ...cell, capacity: BigInt(cell.capacity) })) };
}

function fixtureSigner(fixture: FixtureWallet, client: ccc.Client): Wallet {
  const owner = ccc.Script.from(fixture.owner);
  const sender = {
    client, type: fixture.kind === "omni" ? ccc.SignerType.EVM : ccc.SignerType.CKB,
    signType: fixture.kind === "joy" ? ccc.SignerSignType.JoyId :
      fixture.kind === "omni" ? ccc.SignerSignType.EvmPersonal : ccc.SignerSignType.CkbSecp256k1,
    isConnected: async () => window.brantP23Wallet === fixture,
    getRecommendedAddressObj: async () => new ccc.Address(owner, "ckt"),
    getIdentity: async () => fixture.identity ?? "",
    prepareTransaction: async (tx: ccc.Transaction) => tx,
    async signOnlyTransaction(tx: ccc.Transaction) {
      const index = tx.inputs.findIndex(input => owner.eq(input.cellOutput!.lock));
      const cells = tx.inputs.map(input => ({ lock: input.cellOutput!.lock, capacity: input.cellOutput!.capacity.toString(),
        type: input.cellOutput!.type, data: input.outputData! }));
      return ccc.Transaction.from(methods.transactionTo(await fixture.approve(methods.transactionFrom(tx), index, cells)));
    },
  };
  return { owner, signer: sender as unknown as ccc.Signer, joyWitnessBytes: fixture.witnessBytes };
}

function formDataFor(label: string, symbol: string, decimals: number) {
  return { name: label, symbol, decimals };
}

function PriceHistory({ state, market }: { state: TradeHistory; market: ExchangeMarket }) {
  const scale = 10n ** BigInt(market.decimals);
  const prices = state.executions.map(row => Number(BigInt(row.gross) * scale / BigInt(row.amount)) / 1e8);
  const low = prices.reduce((value, item) => Math.min(value, item), Infinity);
  const high = prices.reduce((value, item) => Math.max(value, item), -Infinity);
  const line = prices.map((item, index) =>
    `${8 + 304 * index / Math.max(1, prices.length - 1)},${high === low ? 40 : 72 - 64 * (item - low) / (high - low)}`).join(" ");
  return prices.length > 1
    ? <svg className="exchange-price-chart" viewBox="0 0 320 80" role="img" aria-label="Confirmed execution prices in order">
      <polyline stroke="currentColor" strokeWidth="2" fill="none" points={line} />
    </svg>
    : <p>{prices.length ? `First confirmed trade at ${prices[0]} CKB per ${market.symbol}` : "Price history starts with the first confirmed trade."}</p>;
}

function LaunchMetrics({ state, market,integrated=false }: { state: LaunchState; market: ExchangeMarket;integrated?:boolean }) {
  const {locale}=useLocale();
  const t=(english:string,chinese:string)=>integrated&&locale==="zh-CN"?chinese:english;
  const supply = BigInt(state.terms.supply), sold = supply - BigInt(state.inventory);
  const scale = 10n ** BigInt(market.decimals);
  const slope = BigInt(state.terms.linearReserve) * supply + 2n * BigInt(state.terms.quadraticReserve) * sold;
  const price = slope * scale / (supply * supply);
  return <>
    <dl className="exchange-market-metrics">
      <div><dt>{t("Curve price per","曲线单价")} {market.symbol}</dt><dd>{unit(price)} CKB</dd></div>
      <div><dt>{t("Implied value of sold supply","已售代币估值")}</dt><dd>{unit(slope * sold / (supply * supply))} CKB</dd></div>
      <div><dt>{t("Curve reserve","曲线储备")}</dt><dd>{unit(state.reserve)} CKB</dd></div>
      <div><dt>{t("Confirmed curve volume","曲线成交量")}</dt><dd>{unit(state.volume)} CKB</dd></div>
    </dl>
    <p>{formatTokenAmount(sold, market.decimals)} of {formatTokenAmount(supply, market.decimals)} {market.symbol} sold</p>
    <progress aria-label="Launch progress" value={Number(sold * 10000n / supply)} max={10000} />
    {!integrated&&<PriceHistory state={state} market={market} />}
  </>;
}

export default function ExchangeApp(config: Config) {
  const client = useMemo(() => new ExchangeCkbClient(rpcPath, config.manifest), [config.manifest]);
  const clients = useMemo(() => [{ name: config.manifest.chain === "ckb_testnet" ? "Pudge Testnet" : "Brant isolated CKB", client }],
    [client, config.manifest.chain]);
  if(config.surface)return <ExchangeDesk key={config.surface+":"+config.initialMarket?.id} {...config} client={client}/>;
  return <Provider name="Brant Exchange" defaultClient={client} clientOptions={clients} signersController={rovekoSignersController}>
    <ExchangeDesk {...config} client={client} />
  </Provider>;
}

function ExchangeDesk({ manifest, directRpc, fixtureEnabled, preparationOnly, client,surface,initialMarket,initialCatalog }: Config & { client: ExchangeCkbClient }) {
  const connected = useSigner();
  const account=useAccount();
  const { open } = useCcc();
  const {locale}=useLocale();
  const zh=locale==="zh-CN";
  const t=(english:string,chinese:string)=>surface&&zh?chinese:english;
  const [fixture, setFixture] = useState<FixtureWallet>();
  const [wallet, setWallet] = useState<Wallet>();
  const [tab, setTab] = useState<Tab>(surface==="trade"||surface==="holdings"||!surface?"Markets":surface==="activity"?"Recovery":
    ({launch:"Launch",import:"Import",maker:"Maker",community:"Community",recovery:"Recovery"} as const)[surface]);
  const [catalog, setCatalog] = useState<ExchangeMarket[]>(initialCatalog??(initialMarket?[initialMarket]:[]));
  const [marketId, setMarketId] = useState(initialMarket?.id??"");
  const [book, setBook] = useState<ExchangeBook>(initialMarket&&initialMarket.kind!=="launch"?"vaultFee":"standaloneFee");
  const [tradeSide, setTradeSide] = useState<"ask" | "bid">("ask");
  const [depth, setDepth] = useState<DepthRow[]>([]);
  const [depthChecked,setDepthChecked]=useState(false);
  const [cursor, setCursor] = useState<string>();
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [review, setReview] = useState<Review>();
  const [active, setActive] = useState<Status>();
  const [reviewAction, setReviewAction] = useState("");
  const [published, setPublished] = useState<ExchangePoint>();
  const [referral, setReferral] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [launchState, setLaunchState] = useState<LaunchState>();
  const [bookHistory, setBookHistory] = useState<TradeHistory>();
  const [walletBalance, setWalletBalance] = useState<{ capacity: string; tokens: string }>();
  const [balanceState,setBalanceState]=useState<"loading"|"ready"|"error">("loading");
  const [marketReadError,setMarketReadError]=useState(false);
  const [readVersion,refreshReads]=useState(0);
  const [tradeAmount,setTradeAmount]=useState("");
  const [tradeEntry,setTradeEntry]=useState<"budget"|"quantity">("budget");
  const [launchDraft,setLaunchDraft]=useState({name:"",symbol:"",supply:"1000000",raise:"10000",decimals:"8"});
  const actionLock=useRef(false);
  const [community, setCommunity] = useState<Community>();
  const [shards, setShards] = useState<Record<string, boolean>>({});
  const [independent, setIndependent] = useState(false);
  const [savedApproval,setSavedApproval]=useState<{id:string;txHash:string;signed:RawTx}>();
  const [directApproval,setDirectApproval]=useState<DirectApproval>();
  const [recoverySigner, setRecoverySigner] = useState<ccc.Signer>();
  const [recoveryProof, setRecoveryProof] = useState<File>();
  const [activity,setActivity]=useState<Status[]>([]);
  const [makerRows,setMakerRows]=useState([0]);
  const [marketSource,setMarketSource]=useState<"curve"|"book">(initialMarket?.kind==="launch"?"curve":"book");
  const market = catalog.find(entry => entry.id === marketId) ?? catalog[0];
  const directKey=wallet?`brant.exchange.direct.${manifest.genesis}.${wallet.owner.hash()}`:undefined;
  const custodyAmount=BigInt(launchState?.position?.balance??0);
  const preview = useMemo(()=>{
    if(!market||!launchState||!tradeAmount)return;
    try {
      const terms={supply:BigInt(launchState.terms.supply),linearReserve:BigInt(launchState.terms.linearReserve),
        quadraticReserve:BigInt(launchState.terms.quadraticReserve),capacityFloor:BigInt(launchState.terms.capacityFloor)};
      const inventory=BigInt(launchState.inventory);
      if(tradeSide==="ask"&&tradeEntry==="budget")return fixedCurveBuyWithinBudget(terms,inventory,parseTokenAmount(tradeAmount,8));
      const quantity=parseTokenAmount(tradeAmount,market.decimals);
      if(tradeSide==="bid"&&wallet&&quantity>custodyAmount)return;
      return {quantity,gross:fixedCurveQuote(terms,inventory,tradeSide==="ask"?"buy":"sell",quantity)};
    }catch{return undefined;}
  },[market,launchState,tradeAmount,tradeSide,tradeEntry,wallet,custodyAmount]);

  async function refreshCatalog() {
    const entries = await api<ExchangeMarket[]>({ action: "catalog" });
    setCatalog(entries);
  }

  async function refreshLaunch() {
    if (market?.kind !== "launch") return;
    setLaunchState(await api<LaunchState>({ action: "launchState", initialization: market.source.txHash,
      collectorFees: market.collectorFees, owner: wallet?.owner.hash() }));
  }

  useEffect(() => {
    if (manifest.chain !== "ckb_testnet" || !wallet) { setWalletBalance(undefined); return; }
    let current = true;
    setBalanceState("loading");
    void api<{ capacity: string; tokens: string }>({ action: "walletBalance", owner: wallet.owner, type: market?.type })
      .then(balance => { if (current) {setWalletBalance(balance);setBalanceState("ready");} })
      .catch(() => { if (current) setBalanceState("error"); });
    return () => { current = false; };
  }, [wallet, market?.id, active?.state, manifest.chain,readVersion]);

  useEffect(() => {
    if (manifest.chain !== "ckb_testnet" || market?.kind !== "launch") return;
    let current = true;
    setMarketReadError(false);
    void api<LaunchState>({ action: "launchState", initialization: market.source.txHash,
      collectorFees: market.collectorFees, owner: wallet?.owner.hash() })
      .then(state => { if (current) setLaunchState(state); }).catch(() => {if(current)setMarketReadError(true);});
    return () => { current = false; };
  }, [market?.id, wallet, active?.state, manifest.chain,readVersion]);

  useEffect(() => {
    setBookHistory(undefined);
    if (manifest.chain !== "ckb_testnet" || !market || market.kind === "launch") return;
    let current = true;
    setMarketReadError(false);
    void api<TradeHistory>({ action: "bookHistory", market: market.id })
      .then(history => { if (current) setBookHistory(history); }).catch(() => {if(current)setMarketReadError(true);});
    return () => { current = false; };
  }, [market?.id, active?.state, manifest.chain,readVersion]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const link = params.get("ref");
    if (link) sessionStorage.setItem("brant.exchange.referral",link);
    setReferral(link??sessionStorage.getItem("brant.exchange.referral")??"");
    if(link&&!surface)setTab("Community");
    if(params.get("asset"))setMarketId(params.get("asset")!);
    if(!initialMarket&&!initialCatalog?.length&&surface!=="activity"&&surface!=="launch"&&surface!=="import"){
      void refreshCatalog().catch(err => setError(String(err.message)));
    }
  }, []);

  useEffect(() => {
    let current = true;
    setWallet(undefined);
    setWalletBalance(undefined);
    setActive(undefined);
    setSavedApproval(undefined);
    setReview(undefined);
    setActivity([]);
    setPublished(undefined);
    setLaunchState(state=>state?{...state,position:undefined}:undefined);
    if (fixture) {
      const selected = fixtureSigner(fixture, client);
      void qualifyExchangeWallet(selected.signer, manifest.genesis, selected.owner).then(() => {
        if (current) setWallet(selected);
      }).catch(err => { if (current) setError(err.message); });
    } else if (connected) {
      void (async () => {
        const address = await connected.getRecommendedAddressObj();
        let owner = address.script, signer = connected, joyWitnessBytes: number | undefined;
        if (connected.signType === ccc.SignerSignType.JoyId) {
          joyWitnessBytes = 969;
          if (manifest.chain === "ckb_dev" && owner.codeHash === pudgeJoyIdCodeHash) {
            const bound = await bindHostedJoyIdSigner({
              getAddressObj: () => connected.getRecommendedAddressObj(), getIdentity: () => connected.getIdentity(),
              signMessageRaw: challenge => connected.signMessageRaw(challenge),
            }, pudgeJoyIdCodeHash, manifest.wallets.joy[0].codeHash);
            owner = bound.lock;
            signer = {
              client, type: connected.type, signType: connected.signType,
              isConnected: () => connected.isConnected(), getIdentity: () => connected.getIdentity(),
              getRecommendedAddressObj: async () => new ccc.Address(owner, "ckt"),
              signOnlyTransaction: (tx: ccc.Transaction) => bound.sign(tx, tx.inputs.map(input => input.cellOutput!.lock)),
            } as unknown as ccc.Signer;
          }
        }
        await qualifyExchangeWallet(signer, manifest.genesis, owner);
        if (current) setWallet({ owner, signer, joyWitnessBytes });
      })().catch(err => { if (current) setError(err.message); });
    }
    return () => { current = false; };
  }, [client, connected, fixture, manifest, surface?account.owner:undefined]);

  useEffect(() => {
    if (!wallet) return;
    const key = `brant.exchange.${manifest.genesis}.${wallet.owner.hash()}`;
    let alive = true;
    void (async () => {
      const saved = localStorage.getItem(key);
      if (saved) {
        const { id, signed, txHash } = JSON.parse(saved);
        if (alive && txHash) {
          setSavedApproval({id,signed,txHash});
          setActive({ id, txHash, state: "submitted", message: "Wallet approved. Checking for a chain receipt." });
        }
        const result = await api<Status>({ action: "submit", id, signed });
        if (alive) setActive(result);
      } else {
        const attempts = await api<Status[]>({ action: "recover", owner: wallet.owner.hash() });
        const last = localStorage.getItem(`${key}.receipt`);
        const status = attempts[0] ?? (last ? await api<Status>({ action: "status", id: last }) : undefined);
        if (alive && status) setActive(status);
      }
    })().catch(err => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [wallet, manifest.genesis]);

  useEffect(()=>{
    setDirectApproval(undefined);
    if(!directKey)return;
    const saved=localStorage.getItem(directKey);
    if(saved)setDirectApproval(JSON.parse(saved));
  },[directKey]);

  async function checkIndependent(attempt:DirectApproval,retry=false){
    if(!directKey)throw Error("Connect the wallet that signed this recovery");
    const rpc=nativeRpc(directRpc);
    const receipt=await directExchangeReceipt(rpc,manifest.genesis,attempt.txHash,attempt.signed.inputs);
    if(receipt.state==="confirmed"||receipt.state==="competing-spend"){
      localStorage.removeItem(directKey);
      setDirectApproval(undefined);
      refreshReads(value=>value+1);
      setNotice(receipt.state==="confirmed"?`Recovery confirmed: ${receipt.receipt}`:`Another transaction spent a recovery input: ${receipt.receipt}`);
      return;
    }
    if(receipt.state==="unknown"&&retry){
      await verifyExchangeManifest(rpc,manifest);
      await rpc("estimate_cycles",[attempt.signed]);
      if(await rpc("send_transaction",[attempt.signed,"passthrough"])!==attempt.txHash)throw Error("Unexpected recovery transaction hash");
    }
    setNotice(receipt.state==="unknown"&&!retry?"No chain receipt yet. Your signed recovery is saved.":"Recovery is waiting for chain confirmation.");
  }

  useEffect(()=>{
    if(surface!=="activity"||!wallet)return;
    let current=true;
    void api<Status[]>({action:"activity",owner:wallet.owner.hash()}).then(rows=>{if(current)setActivity(rows);})
      .catch(err=>{if(current)setError(err.message);});
    return ()=>{current=false;};
  },[surface,wallet,active?.state]);

  useEffect(() => {
    if (!active || active.state !== "submitted") return;
    let alive = true,polling=false;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible"||polling) return;
      polling=true;
      void api<Status>({ action: "status", id: active.id }).then(state => {
        if (alive && state.state !== "submitted" && state.state !== "reviewed") setActive(state);
      }).catch(() => {}).finally(()=>{polling=false;});
    }, manifest.chain === "ckb_testnet" ? 5000 : 1200);
    return () => { alive = false; clearInterval(timer); };
  }, [active, manifest.chain]);

  useEffect(() => {
    if (!active || !["confirmed", "competing-spend","expired","released"].includes(active.state)) return;
    if (wallet) {
      const key = `brant.exchange.${manifest.genesis}.${wallet.owner.hash()}`;
      const stored = localStorage.getItem(key);
      if (stored && JSON.parse(stored).id === active.id) localStorage.removeItem(key);
      localStorage.setItem(`${key}.receipt`, active.id);
    }
    setSavedApproval(undefined);
    setReview(current=>current?.id===active.id?undefined:current);
    if (active.state !== "confirmed") return;
    if (reviewAction === "register" || reviewAction === "post" || reviewAction === "launch") {
      setPublished({ txHash: active.txHash, index: "0x0" });
    }
    void refreshCatalog().catch(() => {});
  }, [active, manifest.genesis, reviewAction, wallet]);

  const choose = (next: Tab) => { setTab(next); setNotice(""); setError(""); };
  async function run(work: () => Promise<void>) {
    if(actionLock.current)return;
    actionLock.current=true;
    setBusy(true); setError(""); setNotice("");
    try { await work(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
    finally { actionLock.current=false;setBusy(false); }
  }
  function requireWallet() {
    if (!wallet) throw Error("Connect a wallet to review this transaction");
    return wallet;
  }
  async function makeReview(operation: Record<string, unknown>, label?: Record<string, unknown>) {
    const selected = requireWallet();
    if (review) throw Error("Cancel or approve the open review first");
    if(directApproval)throw Error("Check the saved recovery before spending from this wallet");
    if (localStorage.getItem(`brant.exchange.${manifest.genesis}.${selected.owner.hash()}`)) {
      throw Error("A signed transaction is awaiting reconciliation. Refresh its status before starting a new review.");
    }
    setIndependent(false);
    setReview(await api<Review>({ action: "operation", operation, owner: selected.owner, joyWitnessBytes: selected.joyWitnessBytes, label }));
    setReviewAction(String(operation.action));
  }
  async function requestDepth(next?: string) {
    if (!market) throw Error("Import a token before opening its order book");
    const page = await api<{ entries: DepthEntry[]; cursor?: string }>({ action: "depth", type: market.type, side: tradeSide, book, cursor: next });
    const rows = page.entries.flatMap((entry): DepthRow[] => {
      if (entry.cell && entry.quantity && entry.gross) {
        return [{ root: entry.root, outPoint: entry.cell.outPoint, position: 0, quantity: entry.quantity, gross: entry.gross }];
      }
      if (!entry.outPoint || !entry.levels) return [];
      const amount = tradeSide === "ask" ? entry.fundedBook?.tokens : entry.fundedBook?.capacity;
      return entry.levels.map(level => ({ ...level, root: entry.root, outPoint: entry.outPoint!, funded: amount }));
    });
    setDepth(prior => next ? [...prior, ...rows] : rows);
    setDepthChecked(true);
    setCursor(page.cursor);
    if (!next) setPicks({});
  }
  const rowId = (row: DepthRow) => `${pointText(row.outPoint)}-${row.position}`;
  async function sweep() {
    const selected = requireWallet();
    if (!market || review) throw Error("Choose a market and finish any open review");
    if(directApproval)throw Error("Check the saved recovery before spending from this wallet");
    if (localStorage.getItem(`brant.exchange.${manifest.genesis}.${selected.owner.hash()}`)) {
      throw Error("A signed transaction is awaiting reconciliation. Refresh its status before starting a new review.");
    }
    const groups = new Map<string, { root: ExchangePoint; outPoint: ExchangePoint; positions: { position: number; quantity: string }[] }>();
    for (const row of depth) {
      const value = picks[rowId(row)];
      if (!value) continue;
      const raw = parseTokenAmount(value, market.decimals);
      if(raw>BigInt(row.quantity))throw Error("The amount exceeds the displayed price level. Refresh the book and revise the amount.");
      const key = pointText(row.outPoint);
      const group = groups.get(key) ?? { root: row.root, outPoint: row.outPoint, positions: [] };
      group.positions.push({ position: row.position, quantity: raw.toString() });
      groups.set(key, group);
    }
    if (!groups.size) throw Error("Enter an amount at one or more levels");
    const next = await api<Review>({ action: "sweep", type: market.type, book, fills: [...groups.values()], side: tradeSide,
      owner: selected.owner, joyWitnessBytes: selected.joyWitnessBytes, referral: referral ? point(referral) : undefined });
    setIndependent(false); setReviewAction("sweep"); setReview(next);
  }

  async function approve() {
    if (preparationOnly || !review) return;
    const selected = requireWallet();
    const key = `brant.exchange.${manifest.genesis}.${selected.owner.hash()}`;
    const last = localStorage.getItem(key);
    let signed: RawTx;
    if (!independent && last && JSON.parse(last).id === review.id) signed = JSON.parse(last).signed;
    else {
      if(!independent){
        const status=await api<Status>({action:"status",id:review.id});
        if(status.state!=="reviewed"){setActive(status);setReview(undefined);return;}
      }
      const checked = await signFundedOrderReview(independent ? recoverySigner ?? selected.signer : selected.signer, rawReview(review), {
        owner: selected.owner, genesis: manifest.genesis, feeRate: BigInt(review.feeRate),
      });
      signed = methods.transactionFrom(checked);
      if (!independent) localStorage.setItem(key, JSON.stringify({ id: review.id, txHash: review.txHash, signed }));
    }
    if (independent) {
      if(!directKey)throw Error("Connect the recovery wallet");
      const rpc=nativeRpc(directRpc);
      await verifyExchangeManifest(rpc,manifest);
      await rpc("estimate_cycles",[signed]);
      const attempt={txHash:review.txHash,signed};
      localStorage.setItem(directKey,JSON.stringify(attempt));
      setDirectApproval(attempt);
      setReview(undefined);
      if(await rpc("send_transaction",[signed,"passthrough"])!==attempt.txHash)throw Error("Unexpected recovery transaction hash");
      setNotice("Recovery is waiting for chain confirmation.");
    } else {
      setSavedApproval({id:review.id,txHash:review.txHash,signed});
      setActive({ id: review.id, txHash: review.txHash, state: "submitted", message: "Wallet approved. Checking for a chain receipt." });
      setReview(undefined);
      const state = await api<Status>({ action: "submit", id: review.id, signed });
      setActive(state);
      if (state.state === "competing-spend") localStorage.removeItem(key);
    }
    setReview(undefined);
  }

  async function prepareIndependent(operation: Record<string, unknown>, proof?: File) {
    if (review) throw Error("Finish or cancel the open review");
    const selected = requireWallet();
    if(directApproval)throw Error("Check the saved recovery before preparing another transaction");
    if (localStorage.getItem(`brant.exchange.${manifest.genesis}.${selected.owner.hash()}`)) {
      throw Error("An approved transaction is awaiting reconciliation for this wallet");
    }
    const rpc = nativeRpc(directRpc);
    await verifyExchangeManifest(rpc, manifest);
    const direct = new ExchangeCkbClient(directRpc, manifest);
    const original = selected.signer;
    const signer = fixture ? fixtureSigner(fixture, direct).signer : {
      client: direct, type: original.type, signType: original.signType,
      getIdentity: () => original.getIdentity(), isConnected: () => original.isConnected(),
      getRecommendedAddressObj: () => original.getRecommendedAddressObj(),
      prepareTransaction: (tx: ccc.Transaction) => Promise.resolve(tx),
      signOnlyTransaction: (tx: ccc.Transaction) => original.signOnlyTransaction(tx),
    } as unknown as ccc.Signer;
    const built = await prepareExchangeOperation(rpc, manifest, parseExchangeOperation(operation),
      { ...selected, walletBlocked: new Set(), collectorBlocked: new Set(), prove: proof ? async () => JSON.parse(await proof.text()) : undefined });
    const { review: draft, feeRate, ...details } = built;
    setIndependent(true);
    setRecoverySigner(signer);
    setReview(JSON.parse(JSON.stringify({ ...details, id: draft.tx.hash(), txHash: draft.tx.hash(), transaction: methods.transactionFrom(draft.tx),
      inputs: draft.inputs, walletIndex: draft.walletIndex, fee: draft.fee, feeRate }, (_, value) =>
      typeof value === "bigint" ? value.toString() : value)));
  }

  function importMarket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = fields(event);
    void run(async () => {
      const item = await api<ExchangeMarket>({ action: "import", source: point(str(data, "source")),
        ...formDataFor(str(data, "name"), str(data, "symbol"), Number(str(data, "decimals"))) });
      if(surface){window.location.assign("/portfolio?manage=maker&asset="+encodeURIComponent(item.id));return;}
      await refreshCatalog(); setMarketId(item.id); setDepth([]); setTab("Maker"); setNotice(`${item.symbol} is verified and ready for funded orders.`);
    });
  }

  function submitLaunch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = fields(event);
    void run(async () => {
      const decimals = Number(str(data, "decimals"));
      await makeReview({ action: "launch", supply: parseTokenAmount(str(data, "supply"), decimals).toString(),
        raise: parseTokenAmount(str(data, "raise"), 8).toString(), collectorFees: data.get("fees") === "on" },
      formDataFor(str(data, "name"), str(data, "symbol"), decimals));
    });
  }

  function curveTrade(event: FormEvent<HTMLFormElement>, action: "curveTrade" | "withdraw") {
    event.preventDefault();
    const data = fields(event);
    void run(async () => {
      if (!market) throw Error("Choose a launched token");
      await makeReview({ action, initialization: market.source.txHash, collectorFees: market.collectorFees,
        quantity: parseTokenAmount(str(data, "quantity"), market.decimals).toString(),
        side: str(data, "side"), referral: referral ? point(referral) : undefined,
        maxGross:surface==="trade"&&action==="curveTrade"&&tradeSide==="ask"&&tradeEntry==="budget"&&preview?.quantity
          ?parseTokenAmount(tradeAmount,8).toString():undefined });
    });
  }

  function makerForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = fields(event);
    void run(async () => {
      if (!market) throw Error("Choose an imported or launched token");
      const lines=surface==="maker"
        ? data.getAll("levelSide").map((side,index)=>[side,data.getAll("levelQuantity")[index],data.getAll("levelQuote")[index]].join(" "))
        : str(data, "ladder").split(/\r?\n/).filter(Boolean);
      const levels = lines.map(line => {
        const [side, quantity, quote, extra] = line.trim().split(/\s+/);
        if (extra || !quantity || !quote || !["ask", "bid"].includes(side)) throw Error("Enter one level per line, with side, token quantity and total price in CKB");
        return { side, quantity: parseTokenAmount(quantity, market.decimals).toString(), quote: parseTokenAmount(quote, 8).toString() };
      });
      const source = str(data, "root");
      await makeReview({ action: "post", book, type: market.type, levels, root: source ? point(source) : undefined });
    });
  }

  function exit(event: FormEvent<HTMLFormElement>, offline: boolean) {
    event.preventDefault();
    const data = fields(event);
    void run(async () => {
      if (!market) throw Error("Choose the asset for this publication");
      const operation = { action: "exit", book, type: market.type, root: point(str(data, "root")) };
      await (offline ? prepareIndependent(operation) : makeReview(operation));
    });
  }

  function communityStats(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = fields(event);
    void run(async () => {
      const reference = str(data, "registration");
      const beneficiary = str(data, "beneficiary") || (reference ? undefined : requireWallet().owner.hash());
      setCommunity(await api<Community>({ action: "community", beneficiary, registration: reference ? point(reference) : undefined,
        from: new Date(str(data, "from")).getTime(), to: new Date(str(data, "to")).getTime() }));
    });
  }

  function recoverLaunchOffline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = fields(event);
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("data-recovery");
    void run(async () => {
      if (market?.kind !== "launch") throw Error("Choose a launched token");
      const selected = requireWallet();
      const operation = { initialization: market.source.txHash, collectorFees: market.collectorFees };
      const quantity = parseTokenAmount(str(data, "quantity"), market.decimals);
      if (action === "approve") {
        if (!recoveryProof) throw Error("Choose the proof file produced by the local custody tool");
        return prepareIndependent({ ...operation, action: "withdraw", quantity: quantity.toString() }, recoveryProof);
      }
      const rpc = nativeRpc(directRpc);
      await verifyExchangeManifest(rpc, manifest);
      const state = await recoverExchangeLaunch(rpc, manifest, operation);
      const request = exchangeWithdrawalProofRequest(state, selected.owner.hash(), quantity);
      const url = URL.createObjectURL(new Blob([JSON.stringify(request, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "brant-withdrawal-request.json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Custody proof request saved. Open it with the local Brant proof tool.");
    });
  }

  const selectedBook = <label>{t("Liquidity pool","流动性池")}<select aria-label={t("Liquidity pool","流动性池")} value={book} onChange={event => {
    setBook(event.target.value as ExchangeBook); setPicks({}); setDepth([]); setDepthChecked(false);setCursor(undefined);
  }}>{books.map(entry => <option key={entry.key} value={entry.key}>{t(entry.label,
    (entry.key.startsWith("vault")?"金库":"订单")+(entry.key.endsWith("Fee")?" · 0.30% 手续费":" · 无交易手续费"))}</option>)}</select></label>;
  const assetPicker = <label>{t("Token","代币")}<select aria-label={t("Token","代币")} value={market?.id ?? ""} onChange={event => {
    setMarketId(event.target.value); setPicks({}); setDepth([]); setCursor(undefined); setLaunchState(undefined);
  }}>{catalog.length ? catalog.map(entry => <option key={entry.id} value={entry.id}>{entry.symbol} · {entry.name}</option>) : <option value="">No tokens yet</option>}</select></label>;

  const Wrapper=surface?"section":"main";
  const referralField=<label>{t("Community referral","社区推荐")}<input value={referral} onChange={event=>{
    const value=event.target.value;setReferral(value);
    if(value)sessionStorage.setItem("brant.exchange.referral",value);else sessionStorage.removeItem("brant.exchange.referral");
  }} placeholder={t("Optional registration reference","可选的社区登记编号")}/></label>;
  const statusText=(state:Status)=>({
    reviewed:t("Ready for wallet approval","等待钱包批准"),submitted:t("Approval saved. Waiting for a chain receipt.","已保存批准，正在等待链上回执。"),
    confirmed:t("Confirmed on CKB","已在 CKB 确认"),"competing-spend":t("Another transaction used an input first","资金已被另一笔交易使用"),
    released:t("Review cancelled","已取消审核"),expired:t("Review expired","审核已过期"),
  } as Record<string,string>)[state.state]??state.message;

  const reviewCard = review && <aside className="exchange-panel exchange-review" aria-label="Transaction review">
        <h2>{t('Review transaction','审核交易')}</h2><p>{review.disclosure ?? (independent ? "This recovery goes directly to your local CKB node." : "Check the amounts before approving in your wallet.")}</p>
        <dl className="exchange-breakdown">
          {market&&BigInt(review.quantity??0)>0n&&<div><dt>{t("Token amount","代币数量")}</dt>
            <dd>{formatTokenAmount(BigInt(review.quantity!),market.decimals)} {market.symbol}</dd></div>}
          <div><dt>{t('Gross trade amount','交易总额')}</dt><dd>{unit(review.gross)} CKB</dd></div>
          <div><dt>{t('Trade fee','交易手续费')}</dt><dd>{unit(review.fees.total)} CKB</dd></div>
          <div><dt>{t('Community share','社区份额')}</dt><dd>{unit(review.fees.community)} CKB</dd></div>
          <div><dt>{t('Platform share','平台份额')}</dt><dd>{unit(review.fees.platform)} CKB</dd></div>
          <div><dt>{t('Network fee','网络费')}</dt><dd>{unit(review.fee)} CKB</dd></div>
          <div><dt>{t('Capacity occupied in wallet outputs','钱包输出占用容量')}</dt><dd>{unit(review.accounting?.occupied ?? review.occupied)} CKB</dd></div>
          <div><dt>{t('Spendable capacity returned','退回的可用容量')}</dt><dd>{unit(review.accounting?.returned ?? review.returned)} CKB</dd></div>
          {BigInt(review.deposited ?? 0) > 0n && <div><dt>Funded capacity deposited</dt><dd>{unit(review.deposited)} CKB</dd></div>}
          {BigInt(review.released ?? 0) > 0n && <div><dt>Capacity withdrawn</dt><dd>{unit(review.released)} CKB</dd></div>}
          {BigInt(review.collectorClaims ?? 0) > 0n && <div><dt>Fees included in claim</dt><dd>{unit(review.collectorClaims)} CKB</dd></div>}
          {BigInt(review.sponsoredCapacity ?? 0) > 0n && <div><dt>Additional settlement capacity</dt><dd>{unit(review.sponsoredCapacity)} CKB</dd></div>}
        </dl>
        <p className="exchange-reference"><code title={review.txHash}>{brief(review.txHash)}</code> · {review.inputs.length - review.walletIndex} wallet inputs</p>
        <div className="exchange-actions">
          <button className="exchange-primary" disabled={busy || preparationOnly} onClick={() => void run(approve)}>{t('Approve with wallet','在钱包中批准')}</button>
          <button disabled={busy} onClick={() => void run(async () => {
            if (!independent) await api({ action: "release", id: review.id });
            setReview(undefined);
          })}>{t('Cancel review','取消审核')}</button>
        </div>
      </aside>;

  return <Wrapper className={surface?"brant-phase2":"exchange-app"}>
    {!surface&&<><header className="exchange-top">
      <div><p className="exchange-brand">BRANT <span>{manifest.chain === "ckb_testnet" ? "PUDGE TESTNET" : "ISOLATED"}</span></p><h1>Exchange</h1></div>
      <div className="exchange-wallet">
        {wallet && <code title={wallet.owner.hash()}>{brief(wallet.owner.hash())}</code>}
        <button onClick={() => {
          if (fixtureEnabled && window.brantP23Wallet) setFixture(window.brantP23Wallet);
          else open();
        }}>{wallet ? "Switch wallet" : "Connect wallet"}</button>
      </div>
    </header>
    <nav className="exchange-tabs" aria-label="Exchange navigation">{tabs.map(next =>
      <button key={next} aria-current={tab === next ? "page" : undefined} onClick={() => choose(next)}>{next}</button>)}</nav></>}
    {error && <p className="exchange-message error" role="alert">{error}</p>}
    {notice && <p className="exchange-message" role="status">{notice}</p>}
    {directApproval&&<div className="exchange-message" role="status">
      <a href={`https://pudge.explorer.nervos.org/transaction/${directApproval.txHash}`}>{brief(directApproval.txHash)}</a>
      <button disabled={busy} onClick={()=>void run(()=>checkIndependent(directApproval))}>{t("Check recovery status","检查恢复状态")}</button>
      <button disabled={busy} onClick={()=>void run(()=>checkIndependent(directApproval,true))}>{t("Retry saved recovery","重试已保存的恢复")}</button>
    </div>}
    {wallet&&surface!=="trade"&&<p className="exchange-message" role="status">
      {balanceState==="ready"&&walletBalance?<>{t("Spendable CKB","可用 CKB")} {unit(walletBalance.capacity)} CKB
        {market&&<> · {t("In wallet","钱包余额")} {formatTokenAmount(BigInt(walletBalance.tokens),market.decimals)} {market.symbol}</>}</>
        :balanceState==="loading"?t("Checking spendable balance…","正在检查可用余额…"):t("Spendable balance could not be refreshed.","无法刷新可用余额。")}
      {balanceState==="error"&&<button onClick={()=>refreshReads(value=>value+1)}>{t("Retry","重试")}</button>}
    </p>}
    {active && <div className="exchange-message" role="status"><strong>{surface?statusText(active):active.message}</strong>
      {manifest.chain === "ckb_testnet"
        ? <a href={`https://pudge.explorer.nervos.org/transaction/${active.txHash}`} target="_blank" rel="noreferrer">{brief(active.txHash)}</a>
        : <code title={active.txHash}>{brief(active.txHash)}</code>}
      {active.state === "competing-spend" && <button onClick={() => void run(() => requestDepth())}>{t('Refresh live quote','刷新实时报价')}</button>}
      {active.state==="submitted"&&savedApproval&&<button disabled={busy} onClick={()=>void run(async()=>{
        const state=await api<Status>({action:"submit",id:savedApproval.id,signed:savedApproval.signed});
        setActive(state);
      })}>{t("Check or retry saved approval","检查或重试已保存的批准")}</button>}
    </div>}
    <div className={review && surface!=="trade" ? "exchange-grid reviewing" : "exchange-grid"}>
      <section className={surface==="trade"?"phase2-trade": "exchange-panel"}>
        {surface==="trade"&&market&&<>
          <header className="preview-market">
            <div className="preview-identity"><span className="preview-token-mark" aria-hidden="true">{market.symbol[0]}</span>
              <div><h1>{market.symbol} / CKB</h1><p>{market.name}</p></div>
            </div>
            <div className="exchange-actions">
              <Link href={`/portfolio?manage=maker&asset=${market.id}`}>{t("Manage orders and vaults","管理订单与金库")}</Link>
              <Link href={`/portfolio?manage=recovery&asset=${market.id}`}>{t("Withdraw or recover","提取或恢复")}</Link>
            </div>
          </header>
          <div className="preview-layout">
            <div className="preview-market-column preview-chart-column">
              <PreviewChart market={null} zh={zh} loading={!marketReadError&&(market.kind==="launch"?!launchState:!bookHistory)} stale={marketReadError}
                observed={{symbol:market.symbol,decimals:market.decimals,executions:(market.kind==="launch"?launchState:bookHistory)?.executions??emptyExecutions}}/>
              <section className="preview-card preview-recent">
                <div className="preview-card-heading"><h2>{t("Recent trades","最近成交")}</h2><Link href="/activity">{t("View activity","查看活动")}</Link></div>
                {((market.kind==="launch"?launchState:bookHistory)?.executions??[]).length>0?
                  <div className="exchange-table-wrap"><table><thead><tr><th>{t("Time","时间")}</th><th>{t("Quantity","数量")}</th><th>{t("Gross amount","成交金额")}</th><th>{t("Receipt","回执")}</th></tr></thead>
                    <tbody>{(market.kind==="launch"?launchState:bookHistory)?.executions.slice(-6).reverse().map((row,index)=>
                      <tr key={row.txHash??index}><td>{new Date(Number(row.timestampMs)).toLocaleString(locale,{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})}</td>
                        <td>{formatTokenAmount(BigInt(row.amount),market.decimals)} {market.symbol}</td><td>{unit(row.gross)} CKB</td>
                        <td>{row.txHash&&<a href={`https://pudge.explorer.nervos.org/transaction/${row.txHash}`}>{t("Explorer","浏览器")}</a>}</td></tr>)}</tbody>
                  </table></div>
                  :<p>{marketReadError?t("Trade history is temporarily unavailable.","交易历史暂不可用。"):
                    (market.kind==="launch"?launchState:bookHistory)?t("No confirmed trades yet.","暂无已确认成交。"):t("Loading trade history…","正在加载交易历史…")}</p>}
              </section>
              <section className="preview-card preview-recent"><h2>{t("Market details","市场详情")}</h2>
                {marketReadError&&<p role="status">{t("Market data could not be refreshed.","无法刷新市场数据。")}
                  <button type="button" onClick={()=>refreshReads(value=>value+1)}>{t("Retry","重试")}</button></p>}
                {market.kind==="launch"&&launchState&&<LaunchMetrics state={launchState} market={market} integrated/>}
                {market.kind!=="launch"&&bookHistory&&<p>{t("Confirmed book volume recorded by Brant","Brant 记录的已确认成交量")} {unit(bookHistory.volume)} CKB</p>}
                {depth.length>0&&marketSource==="book"&&<p>{t("Executable on loaded levels","已加载档位可成交数量")} {formatTokenAmount(depth.reduce((sum,row)=>sum+BigInt(row.quantity),0n),market.decimals)} {market.symbol}</p>}
              </section>
            </div>
            <section className="preview-market-column preview-ticket-column">
              <div className="preview-card preview-ticket phase2-ticket" data-side={tradeSide==="ask"?"buy":"sell"}>
                <h2>{t("Trade","交易")}</h2>
                <div className="preview-segment" aria-label={t("Trade direction","交易方向")}>
                  <button type="button" disabled={busy||!!review} aria-pressed={tradeSide==="ask"} onClick={()=>{setTradeSide("ask");setTradeAmount("");setDepth([]);setDepthChecked(false);setPicks({});setCursor(undefined);}}>{t("Buy","买入")}</button>
                  <button type="button" disabled={busy||!!review} aria-pressed={tradeSide==="bid"} onClick={()=>{setTradeSide("bid");setTradeAmount("");setDepth([]);setDepthChecked(false);setPicks({});setCursor(undefined);}}>{t("Sell","卖出")}</button>
                </div>
                {market.kind==="launch"&&<label>{t("Trading venue","交易场所")}
                  <select disabled={busy||!!review} value={marketSource} onChange={event=>setMarketSource(event.target.value as "curve"|"book")}>
                    <option value="curve">{t("Launch curve","发行曲线")}</option><option value="book">{t("Order book","订单簿")}</option>
                  </select></label>}
                <details className="preview-funding"><summary>{t("Community referral","社区推荐")}{referral&&" ✓"}</summary>{referralField}</details>
                {marketSource==="curve"&&market.kind==="launch"?<>
                  <form className="phase2-curve-ticket" onSubmit={event=>{
                    event.preventDefault();
                    if(!wallet){open();return;}
                    curveTrade(event,"curveTrade");
                  }}>
                    <input type="hidden" name="side" value={tradeSide==="ask"?"buy":"sell"}/>
                    <input type="hidden" name="quantity" value={preview?.quantity?formatTokenAmount(preview.quantity,market.decimals):""}/>
                    <label className="preview-well">
                      {tradeSide==="ask"&&tradeEntry==="budget"?t("You pay (before fees)","支付金额（不含费用）"):t("Token amount","代币数量")}
                      <span className="preview-well-row"><input aria-label={tradeSide==="ask"&&tradeEntry==="budget"?t("CKB budget","CKB 预算"):t("Token amount","代币数量")}
                        value={tradeAmount} onChange={event=>setTradeAmount(event.target.value)} inputMode="decimal" placeholder="0.00"/>
                        <strong>{tradeSide==="ask"&&tradeEntry==="budget"?"CKB":market.symbol}</strong></span>
                    </label>
                    <div className="preview-presets">
                      {tradeSide==="ask"?<>
                        {[20,50,100,250].map(value=><button key={value} type="button" onClick={()=>{setTradeEntry("budget");setTradeAmount(String(value));}}>{value} CKB</button>)}
                        <button type="button" onClick={()=>{setTradeEntry(tradeEntry==="budget"?"quantity":"budget");setTradeAmount("");}}>
                          {tradeEntry==="budget"?t("Enter token amount","输入代币数量"):t("Enter CKB budget","输入 CKB 预算")}</button>
                      </>:([25,50,75,100].map(percent=><button key={percent} type="button" disabled={!custodyAmount}
                        onClick={()=>setTradeAmount(formatTokenAmount(custodyAmount*BigInt(percent)/100n,market.decimals))}>{percent}%</button>))}
                    </div>
                    <div className="preview-well preview-estimate">
                      <span>{tradeSide==="ask"?t("You receive (estimated)","预计收到"):t("Gross proceeds (before fees)","预计收入（不含费用）")}</span>
                      <div className="preview-well-row"><output>{preview?.quantity?(tradeSide==="ask"?formatTokenAmount(preview.quantity,market.decimals):unit(preview.gross)):"—"}</output>
                        <strong>{tradeSide==="ask"?market.symbol:"CKB"}</strong></div>
                    </div>
                    {wallet&&<div className="preview-ticket-details">
                      <p>{balanceState==="ready"&&walletBalance?<>{t("Spendable CKB","可用 CKB")} <strong>{unit(walletBalance.capacity)} CKB</strong></>
                        :balanceState==="loading"?t("Checking spendable balance…","正在检查可用余额…"):t("Spendable balance unavailable","无法获取可用余额")}</p>
                      <p>{t("Curve holdings","曲线持仓")} <strong>{launchState?formatTokenAmount(custodyAmount,market.decimals):"—"} {market.symbol}</strong></p>
                      {balanceState==="error"&&<button type="button" onClick={()=>refreshReads(value=>value+1)}>{t("Retry balance","重查余额")}</button>}
                    </div>}
                    <button className="exchange-primary" disabled={busy||!!review||Boolean(wallet&&(!preview?.quantity||marketReadError))}>
                      {!wallet?t("Connect wallet","连接钱包"):tradeSide==="ask"?t("Review buy","审核买入"):t("Review sell","审核卖出")}</button>
                  </form>
                </>:<>
                  {selectedBook}
                  <div className="exchange-actions"><button disabled={busy} onClick={()=>void run(()=>requestDepth())}>{t("Load live depth","加载实时深度")}</button>
                    {cursor&&<button disabled={busy} onClick={()=>void run(()=>requestDepth(cursor))}>{t("More levels","更多档位")}</button>}</div>
                  {depthChecked&&!depth.length&&<p role="status">{t("No executable levels on this side.","此方向暂无可成交档位。")}</p>}
                  {!!depth.length&&<form onSubmit={event=>{event.preventDefault();if(!wallet){open();return;}void run(sweep);}}>
                    <div className="exchange-table-wrap"><table><thead><tr><th>{t("Available","可成交")}</th><th>{t("Gross price","总价")}</th><th>{t("Your amount","数量")}</th></tr></thead>
                      <tbody>{depth.map(row=><tr key={rowId(row)}><td>{formatTokenAmount(BigInt(row.quantity),market.decimals)} {market.symbol}</td>
                        <td>{unit(row.gross)} CKB</td><td><input aria-label={t("Amount for level ","档位数量 ")+(row.position+1)} inputMode="decimal"
                          value={picks[rowId(row)]??""} onChange={event=>setPicks({...picks,[rowId(row)]:event.target.value})}/></td></tr>)}</tbody></table></div>
                    <button className="exchange-primary" disabled={busy||!!review}>{!wallet?t("Connect wallet","连接钱包"):
                      tradeSide==="ask"?t("Review buy","审核买入"):t("Review sell","审核卖出")}</button>
                  </form>}
                </>}
                {(marketSource==="book"||market.kind!=="launch")&&!depth.length&&!wallet&&<button type="button" className="exchange-primary" onClick={open}>{t("Connect wallet","连接钱包")}</button>}
              </div>
              {reviewCard}
            </section>
          </div>
        </>}
        {surface==="activity"&&<>
          <h2>{t("Exchange transactions","交易所记录")}</h2>
          {wallet?(activity.length?<ul>{activity.map(entry=><li key={entry.id}><a href={`https://pudge.explorer.nervos.org/transaction/${entry.txHash}`}>{brief(entry.txHash)}</a> · {statusText(entry)}</li>)}</ul>
            :<p>{t("No saved exchange transactions.","暂无已保存的交易记录。")}</p>)
            :<p>{t("Connect a wallet to see exchange activity.","连接钱包以查看交易记录。")}</p>}
        </>}
        {surface==="holdings"&&<>
          <h2>{t("Exchange holdings","交易所持仓")}</h2>
          {assetPicker}
          {market?.kind==="launch"&&wallet&&launchState&&<p>{t("Held in curve custody","曲线托管持仓")} {formatTokenAmount(BigInt(launchState.position?.balance??0),market.decimals)} {market.symbol}</p>}
          {market&&<Link href={`/market/${market.id}`}>{t("Open market","打开市场")}</Link>}
        </>}
        {!surface&&tab === "Markets" && <>
          <div className="exchange-heading"><div><h2>Market discovery</h2><p>Browse live launch markets and independently funded token books.</p></div>
            <button onClick={() => void run(refreshCatalog)}>Refresh markets</button></div>
          {catalog.length ? <ul className="exchange-markets">{catalog.map(entry => <li key={entry.id}>
            <button aria-pressed={market?.id === entry.id} onClick={() => {
              setMarketId(entry.id);
              if (manifest.chain === "ckb_testnet") setBook(entry.kind === "launch" ? "standaloneFee" : "vaultFee");
              setDepth([]); setPicks({}); setCursor(undefined); setLaunchState(undefined);
            }}>
              <span className="exchange-ticker">{entry.symbol}</span><span>{entry.name}<small>{entry.kind === "launch" ? "Fractional launch" : entry.kind === "xudt" ? "Imported xUDT" : "Imported sUDT"}</small></span>
            </button></li>)}</ul> : <p className="exchange-empty">Launch a token or import an existing one to open the first market.</p>}
          {market && <>
            {market.kind !== "launch" && bookHistory && <>
              <p>Confirmed book volume recorded by Brant {unit(bookHistory.volume)} CKB</p>
              <PriceHistory state={bookHistory} market={market} />
            </>}
            <div className="exchange-fields">
              {selectedBook}<label>Trade direction<select value={tradeSide} onChange={event => {
                setTradeSide(event.target.value as "ask" | "bid"); setDepth([]); setPicks({}); setCursor(undefined);
              }}><option value="ask">Buy tokens</option><option value="bid">Sell tokens</option></select></label>
              <label>Community referral <input value={referral} onChange={event => setReferral(event.target.value)} placeholder="Optional registration reference" /></label>
            </div>
            <div className="exchange-actions"><button onClick={() => void run(() => requestDepth())} disabled={busy}>Load live depth</button>
              {cursor && <button onClick={() => void run(() => requestDepth(cursor))} disabled={busy}>More levels</button>}</div>
            {depth.length > 0 && <p>Executable on loaded levels {formatTokenAmount(depth.reduce((sum, row) => sum + BigInt(row.quantity), 0n), market.decimals)}
              {" "}{market.symbol} · {unit(depth.reduce((sum, row) => sum + BigInt(row.gross), 0n))} CKB gross</p>}
            {depth.length > 0 && <div className="exchange-table-wrap"><table><thead><tr><th>Available</th><th>Total price</th><th>Funded book</th><th>Amount to trade</th></tr></thead>
              <tbody>{depth.map(row => <tr key={rowId(row)}>
                <td>{formatTokenAmount(BigInt(row.quantity), market.decimals)} {market.symbol}</td><td>{unit(row.gross)} CKB</td>
                <td>{row.funded === undefined ? "Standalone" : tradeSide === "ask" ? `${formatTokenAmount(BigInt(row.funded), market.decimals)} ${market.symbol}` : `${unit(row.funded)} CKB`}</td>
                <td><input inputMode="decimal" aria-label={`Amount for level ${row.position + 1}`} value={picks[rowId(row)] ?? ""}
                  onChange={event => setPicks({ ...picks, [rowId(row)]: event.target.value })} /></td>
              </tr>)}</tbody></table><button className="exchange-primary" onClick={() => void run(sweep)} disabled={busy}>Review book trade</button></div>}
            {market.kind === "launch" && <div className="exchange-subpanel"><h3>Launch market</h3>
              <button onClick={() => void run(refreshLaunch)}>Refresh launch balance</button>
              {launchState && manifest.chain === "ckb_testnet" && <LaunchMetrics state={launchState} market={market} />}
              {launchState && <p>Available in market {formatTokenAmount(BigInt(launchState.inventory), market.decimals)} {market.symbol} · Your balance {formatTokenAmount(BigInt(launchState.position?.balance ?? "0"), market.decimals)}</p>}
              <form className="exchange-fields" onSubmit={event => curveTrade(event, "curveTrade")}>
                <label>Direction<select name="side"><option value="buy">Buy</option><option value="sell">Sell</option></select></label>
                <label>Token amount<input name="quantity" inputMode="decimal" required /></label>
                <button className="exchange-primary" disabled={busy}>Review launch trade</button>
              </form>
              <form className="exchange-fields" onSubmit={event => curveTrade(event, "withdraw")}>
                <label>Amount to move to your wallet<input name="quantity" inputMode="decimal" required /></label>
                <button disabled={busy}>Review withdrawal</button>
              </form>
            </div>}
          </>}
        </>}
        {tab === "Launch" && <><h2>{t('Launch a token','发行代币')}</h2>
          {surface&&<ol className="launch-steps" aria-label={t("Launch progress","发行进度")}>
            {[t("Token details","代币详情"),t("Review and approve","审核并批准"),t("Confirmation","确认")].map((step,index)=><li key={step}
              aria-current={index===(published||active?.state==="submitted"?2:review?1:0)?"step":undefined}>{step}</li>)}
          </ol>}
          <p>{t('Choose the supply and what buyers would pay for it in total. The launch creates the fixed supply once. The creator has no ongoing mint authority.','设置供应量和全部售出时的总价值。发行只创建一次固定供应量，创建者无法继续铸造。')}</p>
          <div className={surface?"launch-grid":undefined}>
            <form className="exchange-fields" onSubmit={submitLaunch} onChange={event=>{
              const values=fields(event);
              setLaunchDraft({name:str(values,"name"),symbol:str(values,"symbol"),supply:str(values,"supply"),raise:str(values,"raise"),decimals:str(values,"decimals")});
            }}>
              <label>{t('Token name','代币名称')}<input name="name" required placeholder="Juniper" /></label>
              <label>{t('Ticker','代币简称')}<input name="symbol" required placeholder="JUN" /></label>
              <label>{t('Total supply','总供应量')}<input name="supply" inputMode="decimal" defaultValue="1000000" required /></label>
              <label>{t('Decimal places','小数位数')}<input name="decimals" type="number" min="0" max="8" defaultValue="8" required /></label>
              <label className="wide">{t('Total value at full sale (CKB)','全部售出总额（CKB）')}<input name="raise" inputMode="decimal" defaultValue="10000" required /></label>
              <label className="exchange-check wide"><input name="fees" type="checkbox" defaultChecked /> {t('Enable trade fees and community referrals','启用手续费和社区推荐')}</label>
              <button className="exchange-primary" disabled={busy||!!review}>{t('Review token launch','审核发行')}</button>
            </form>
            {surface&&<aside className="launch-aside" aria-label={t("Token preview","代币预览")}>
              <h3>{launchDraft.name||t("Token preview","代币预览")}</h3>
              <p>{launchDraft.symbol.toUpperCase()||"xUDT"} / CKB</p>
              <dl className="exchange-breakdown">
                <div><dt>{t("Fixed supply","固定供应量")}</dt><dd>{launchDraft.supply||"—"}</dd></div>
                <div><dt>{t("Decimal places","小数位数")}</dt><dd>{launchDraft.decimals||"—"}</dd></div>
                <div><dt>{t("Value at full sale","全部售出总额")}</dt><dd>{launchDraft.raise||"—"} CKB</dd></div>
              </dl>
              <p>{t("Your review separates the network fee and the CKB held by the market.","审核页分别显示网络费和市场占用的 CKB。")}</p>
            </aside>}
          </div></>}
        {tab === "Import" && <><h2>{t('Import an existing token','导入现有代币')}</h2><p>{t('Enter a token output from this network to verify its exact identity. Plain xUDT and sUDT assets are supported.','输入当前网络上的代币输出以验证其身份。支持标准 xUDT 和 sUDT。')}</p>
          <form className="exchange-fields" onSubmit={importMarket}>
            <label className="wide">{t('Token output reference','代币输出编号')}<input name="source" placeholder="Transaction ID:output number" required /></label>
            <label>{t('Display name','显示名称')}<input name="name" required /></label><label>{t('Ticker','代币简称')}<input name="symbol" required /></label>
            <label>{t('Decimal places','小数位数')}<input name="decimals" type="number" min="0" max="8" defaultValue="8" required /></label>
            <button className="exchange-primary" disabled={busy}>{t('Verify and import','验证并导入')}</button>
          </form></>}
        {tab === "Maker" && <><h2>{t("Orders and Maker Vaults","订单与做市金库")}</h2><p>{t("Fund orders individually or keep several price levels in one Maker Vault.","单独为订单提供资金，或在同一金库中设置多个价格档位。")}</p>
          <div className="exchange-fields">{assetPicker}{selectedBook}</div>
          <form className="exchange-fields" onSubmit={makerForm}>
            {surface==="maker"?<div className="wide">
              {makerRows.map((id,index)=><fieldset key={id} className="exchange-fields"><legend>{t("Price level","价格档位")} {index+1}</legend>
                <label>{t("Side","方向")}<select name="levelSide"><option value="ask">{t("Sell","卖出")}</option><option value="bid">{t("Buy","买入")}</option></select></label>
                <label>{t("Token amount","代币数量")}<input name="levelQuantity" inputMode="decimal" required/></label>
                <label>{t("Total price (CKB)","总价（CKB）")}<input name="levelQuote" inputMode="decimal" required/></label>
                {makerRows.length>1&&<button type="button" onClick={()=>setMakerRows(makerRows.filter(row=>row!==id))}>{t("Remove level","移除档位")}</button>}
              </fieldset>)}
              <button type="button" onClick={()=>setMakerRows([...makerRows,Math.max(...makerRows)+1])}>{t("Add price level","添加价格档位")}</button>
            </div>:<label className="wide">Order or ladder<textarea name="ladder" placeholder={"ask 1.5 12\nask 2 18\nbid 1 5"} rows={4} required />
              <small>One line per level. Enter ask or bid, token amount, and the total price in CKB.</small></label>}
            {book.startsWith("vault") && <label className="wide">{t('Original vault reference for replacement','用于替换的原始金库编号')}<input name="root" placeholder="Leave blank to create a vault" /></label>}
            <button className="exchange-primary" disabled={busy}>Review {book.startsWith("vault") ? "vault" : "orders"}</button>
          </form>
          <form className="exchange-fields exchange-subpanel" onSubmit={event => exit(event, false)}>
            <label className="wide">{t('Original order or vault reference','原始订单或金库编号')}<input name="root" placeholder="Transaction ID:output number" required /></label>
            <button disabled={busy}>{t('Review cancellation or exit','审核撤单或退出')}</button>
          </form></>}
        {tab === "Community" && <><h2>{t('Community fees','社区费用')}</h2><p>{t('Register a payout wallet and fund independent collectors. The collector balance and funding can be withdrawn together.','登记收款钱包并为独立收款单元提供资金。费用余额和押金可以一起提取。')}</p>
          <form className="exchange-fields" onSubmit={event => { event.preventDefault(); const data = fields(event);
            void run(() => makeReview({ action: "register", shards: Number(str(data, "shards")), curated: data.getAll("curated") })); }}>
            <label>{t('Refundable collector shards','可退还的收款单元')}<input name="shards" type="number" min="0" defaultValue="2" required /></label>
            <label>{t('Featured markets','推荐市场')}<select name="curated" multiple>{catalog.map(entry => <option key={entry.id} value={entry.id}>{entry.symbol} · {entry.name}</option>)}</select></label>
            <button className="exchange-primary" disabled={busy}>{t('Review community registration','审核社区登记')}</button>
          </form>
          {published && reviewAction === "register" && <div className="exchange-message">
            <a href={`${surface?"/community":"/exchange"}?ref=${encodeURIComponent(pointText(published))}`}>{t('Open shareable referral link','打开推荐链接')}</a>
            <button onClick={() => void run(async () => {
              await navigator.clipboard.writeText(new URL(`${surface?"/community":"/exchange"}?ref=${encodeURIComponent(pointText(published))}`, window.location.origin).href);
              setNotice("Referral link copied.");
            })}>{t('Copy referral link','复制推荐链接')}</button></div>}
          <form className="exchange-fields exchange-subpanel" onSubmit={communityStats}>
            <label className="wide">{t('Community payout wallet','社区收款钱包')}<input name="beneficiary" placeholder="Use connected wallet" /></label>
            <label className="wide">{t('Community registration','社区登记编号')}<input name="registration" defaultValue={referral} key={referral} placeholder="Transaction ID:output number" /></label>
            <label>{t('Campaign starts','活动开始')}<input name="from" type="date" defaultValue={new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)} required /></label>
            <label>{t('Campaign ends (exclusive)','活动结束（不含当天）')}<input name="to" type="date" defaultValue={new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)} required /></label>
            <button disabled={busy}>{t('View community and leaderboard','查看社区与排行榜')}</button></form>
          {community && <div className="exchange-subpanel">
            <dl className="exchange-metrics"><div><dt>{t('Active traders','活跃交易者')}</dt><dd>{community.activeTraders}</dd></div>
              <div><dt>{t('Attributed volume','归因成交额')}</dt><dd>{unit(community.volume)} CKB</dd></div>
              <div><dt>{t('Claimable fees','可领取费用')}</dt><dd>{unit(community.claimableFees)} CKB</dd></div>
              <div><dt>{t('Refundable funding','可退还资金')}</dt><dd>{unit(community.refundableCapacity)} CKB</dd></div></dl>
            <h3>{t('Community markets','社区市场')}</h3><ul>{community.markets.map(item => <li key={item.id}>{catalog.find(entry => entry.id === item.id)?.symbol ?? brief(item.id)} · {unit(item.gross)} CKB{item.curated && " · Featured"}</li>)}</ul>
            <h3>{t('Campaign leaderboard','活动排行榜')}</h3><ol>{community.leaderboard.map(item => <li key={item.trader}>{brief(item.trader)} · {unit(item.gross)} CKB</li>)}</ol>
            <h3>{t('Collector balances','收款余额')}</h3>
            {community.shards.map(shard => <label className="exchange-check" key={pointText(shard.outPoint)}>
              <input type="checkbox" checked={Boolean(shards[pointText(shard.outPoint)])} onChange={event => setShards({ ...shards, [pointText(shard.outPoint)]: event.target.checked })} />
              {unit(shard.fees)} CKB accrued · {brief(shard.outPoint.txHash)}
            </label>)}
            {!!community.shards.length && <button disabled={busy} onClick={() => void run(() => makeReview({ action: "claim",
              shards: community.shards.filter(shard => shards[pointText(shard.outPoint)]).map(shard => shard.outPoint) }))}>
              {surface&&!community.shards.some(shard=>shards[pointText(shard.outPoint)])?t("Review claim for all my shards","审核领取我的全部收款单元"):t('Review collector claim','审核费用领取')}</button>}
          </div>}
        </>}
        {surface!=="activity"&&tab === "Recovery" && <><h2>{t('Recover from CKB','从 CKB 恢复')}</h2><p>{t('Use the original publication reference. The exchange reconstructs the current order or vault directly from your local node.','使用原始发布编号直接从 CKB 节点恢复当前订单或金库。')}</p>
          <div className="exchange-fields">{assetPicker}{selectedBook}</div>
          <form className="exchange-fields" onSubmit={event => exit(event, true)}>
            <label className="wide">{t('Original publication reference','原始发布编号')}<input name="root" placeholder="Transaction ID:output number" required /></label>
            <button className="exchange-primary" disabled={busy}>{t('Review independent exit','审核独立退出')}</button>
          </form>
          <button onClick={() => void run(() => prepareIndependent({ action: "claim", shards: [] }))} disabled={busy}>{t('Review independent collector claim','审核独立领取费用')}</button>
          {market?.kind === "launch" && <>{surface&&<form className="exchange-fields exchange-subpanel" onSubmit={event=>curveTrade(event,"withdraw")}>
            <label>{t("Custody tokens to withdraw","提取托管代币")}<input name="quantity" inputMode="decimal" required/></label>
            <button disabled={busy}>{t("Review withdrawal","审核提取")}</button>
          </form>}<form className="exchange-fields exchange-subpanel" onSubmit={recoverLaunchOffline}>
            <label>{t('Custody tokens to withdraw','提取托管代币')}<input name="quantity" inputMode="decimal" required /></label>
            <label>{t('Proof from local Brant custody tool','本地 Brant 工具生成的证明')}<input type="file" accept=".json,application/json" onChange={event => setRecoveryProof(event.target.files?.[0])} /></label>
            <button data-recovery="request" disabled={busy}>{t('Save custody proof request','保存托管证明请求')}</button>
            <button data-recovery="approve" disabled={busy}>{t('Review independent custody withdrawal','审核独立托管提取')}</button>
          </form></>}
        </>}
        {published && reviewAction !== "register" && <p className="exchange-reference">Last publication <code>{pointText(published)}</code></p>}
      </section>
      {surface!=="trade"&&reviewCard}
    </div>
  </Wrapper>;
}
