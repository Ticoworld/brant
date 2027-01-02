"use client";

import Link from 'next/link';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Metric,TokenMark,TradeProgress} from '../TradePreview';
import PreviewChart,{RecentTrades} from '../PreviewChart';
import {copy} from '../copy';
import {RefreshIcon} from '../../design/icons';
import {formatTokenAmount,orderPrice,parseTokenAmount,tokenScale} from '../../../lib/v2-engine/denomination';
import {bestRoute,routeImpactBps,type TradeRoute} from '../../../lib/v2-engine/exchange-route';
import {heldWithTokens} from '../../../lib/v2-engine/exchange-held';
import type {ExchangeMarket} from '../../../lib/v2-engine/exchange-catalog';
import {amountText,api,ckbText,explorer,friendly,parsePoint,useHoldings,useMarketView,usePolled,useText,type MarketView,type Review} from './client';
import {StaleReview,useExchange,type ExchangeConfig} from './use-exchange';
import {ActionSheet,TransactionStatus,useAction} from './Status';
import {LimitTicket,openOrders,OrderList} from './orders';
import {useKeepOfflineCopy} from './offline';
import {originalMarket} from './same-token';

/** Network fees on Pudge are far below this. The review shows the exact amount. */
const feeAllowance=1_000_000n;
const unit=100_000_000n;
/** CKB a wallet must keep so its change, and a token balance it receives, can exist on chain. */
const changeFloor=65n*unit,tokenFloor=215n*unit;

export default function ExchangeTrade({market,...config}:ExchangeConfig&{market:ExchangeMarket}){
  const exchange=useExchange(config),{account,wallet,stage,version}=exchange,{t,zh,locale}=useText();
  const view=useMarketView(market.id,version),data=view.data;
  const [side,setSide]=useState<'buy'|'sell'>('buy'),[mode,setMode]=useState<'market'|'limit'>('market');
  const action=useAction(exchange),holdings=useHoldings(wallet?.owner,version),orders=openOrders(holdings.data,market.id);
  useKeepOfflineCopy();
  const [budget,setBudget]=useState(''),[selling,setSelling]=useState('');
  const owner=wallet?.owner.hash();
  const balances=usePolled(wallet&&(async signal=>{
    const [held,launch]=await Promise.all([
      api<{capacity:string;tokens:string}>({action:'walletBalance',owner:wallet.owner,type:market.type},signal),
      market.kind==='launch'?api<{position?:{balance:string}}>({action:'launchState',initialization:market.source.txHash,collectorFees:market.collectorFees,owner},signal):undefined,
    ]);
    return {capacity:BigInt(held.capacity),wallet:BigInt(held.tokens),custody:BigInt(launch?.position?.balance??0)};
  }),(owner??'')+market.id,20_000,version);
  const held=balances.data;

  const buying=side==='buy',{symbol,decimals}=market,scale=tokenScale(decimals);
  const input=buying?budget:selling,setInput=buying?setBudget:setSelling;
  let amount=0n,invalid=false;
  try{if(input)amount=parseTokenAmount(input.replace(/,/g,''),buying?8:decimals);}catch{invalid=true;}
  const spend=buying?(amount>feeAllowance?amount-feeAllowance:0n):amount;
  const route=useMemo(()=>data&&spend>0n?safeRoute(data,market,side,spend,held):undefined,[data,market,side,spend,held]);

  // The exact transaction behind the displayed quote. A new key prepares a new one.
  const referral=useReferral();
  const request=route&&JSON.stringify(tradeRequest(market,route,side,route.gross,referral));
  const sendable=!!wallet&&!!held&&!exchange.pending&&!invalid;
  const [quote,setQuote]=useState<{key:string;review?:Review;error?:string}>();
  const [attempt,setAttempt]=useState(0);
  const key=request&&sendable?request+owner+attempt:'';
  const prepare=exchange.prepare,release=exchange.release,working=useRef(false);working.current=!!stage;
  const live=useRef<string>(undefined);
  useEffect(()=>{
    if(!key||!request)return;
    let current=true;
    const controller=new AbortController();
    const timer=setTimeout(()=>{
      void prepare(JSON.parse(request),controller.signal).then(review=>{
        if(!current){release(review.id);return;}
        live.current=review.id;setQuote({key,review});
      }).catch(error=>{if(current)setQuote({key,error:friendly(error,t)});});
    },300);
    return()=>{current=false;clearTimeout(timer);controller.abort();};
  },[key,request,prepare,release,t]);
  // Renew an idle quote before its 15 minute hold ends.
  useEffect(()=>{
    if(!quote?.review)return;
    const timer=setTimeout(()=>{if(!working.current&&live.current===quote.review!.id)setAttempt(value=>value+1);},12*60_000);
    return()=>clearTimeout(timer);
  },[quote]);
  const review=quote?.key===key?quote.review:undefined,quoteError=quote?.key===key?quote.error:undefined;
  // Give reserved funds back as soon as the ticket is cleared or the trader leaves.
  useEffect(()=>{if(!key&&live.current&&!working.current&&!exchange.pending){release(live.current);live.current=undefined;}},[key,release,exchange.pending]);
  useEffect(()=>{
    const leave=()=>{if(live.current&&!working.current){release(live.current);live.current=undefined;}};
    window.addEventListener('pagehide',leave);
    return()=>{window.removeEventListener('pagehide',leave);leave();};
  },[release]);

  const [problem,setProblem]=useState('');
  useEffect(()=>setProblem(''),[input,side]);
  const submitted=exchange.active?.state==='submitted';
  const confirmed=exchange.active?.state==='confirmed'?exchange.active.id:'';
  useEffect(()=>{if(confirmed){setBudget('');setSelling('');live.current=undefined;}},[confirmed]);
  const submit=async()=>{
    if(!wallet){account.connect();return;}
    if(quoteError){setAttempt(value=>value+1);return;}
    if(!review)return;
    setProblem('');
    const text=amountText(review.quantity??route?.quantity??0n,decimals)+' '+symbol;
    try{await exchange.approve(review,buying?t(`Bought ${text}.`,`已买入 ${text}。`):t(`Sold ${text}.`,`已卖出 ${text}。`));live.current=undefined;}
    catch(error){
      setProblem(friendly(error,t));
      if(error instanceof StaleReview||/input changed|price changed|TransactionFailedToVerify/i.test(String(error))){view.refresh();setAttempt(value=>value+1);}
    }
  };

  // Keep showing the approved amounts until the trade settles.
  const shown=review??(stage||submitted?quote?.review:undefined);
  const gross=shown?.gross?BigInt(shown.gross):route?.gross,quantity=shown?.quantity?BigInt(shown.quantity):route?.quantity;
  const tradeFee=shown?BigInt(shown.fees.total):route?.fee,networkFee=shown?BigInt(shown.fee):undefined;
  const total=gross!==undefined&&tradeFee!==undefined?(buying?gross+tradeFee+(networkFee??0n):gross-tradeFee-(networkFee??0n)):undefined;
  const occupied=shown&&wallet?heldWithTokens(shown,wallet.owner):0n;
  const ask=data&&(data.curve&&data.curve.inventory>0n?data.price:data.ask),bid=data&&(data.curve&&data.curve.inventory<data.curve.terms.supply?data.price:data.bid);
  const sellable=held?(route&&!buying?(route.venue==='curve'?held.custody:held.wallet):held.custody>held.wallet?held.custody:held.wallet):0n;
  const owned=held?held.custody+held.wallet:0n;
  const unused=buying&&total!==undefined?amount-total:0n;
  const split=!buying&&!!held&&amount>sellable&&amount<=owned;
  const tooMuch=!buying&&!!held&&amount>owned;
  const maximum=held?held.capacity-(data?.curve?changeFloor:tokenFloor):0n;
  const impact=route?routeImpactBps(route):undefined;
  const opening=account.state==='checking'||account.state==='connecting';
  const preparing=!!key&&!review&&!quoteError;
  const progress=stage==='checking'?t('Checking price','正在核对价格'):stage==='wallet'?t('Approve in wallet','在钱包中批准'):stage==='submitting'?t('Submitting','正在提交'):
    submitted?t('Confirming','正在确认'):preparing?t('Preparing','正在准备'):'';
  const label=!wallet?(opening?copy(locale,account.state==='checking'?'walletChecking':'connecting'):account.state==='ready'&&!exchange.walletError?copy(locale,'walletChecking'):copy(locale,'connect'))
    :progress||(quoteError?t('Refresh quote','刷新报价'):buying?t('Buy','买入')+' '+symbol:t('Sell','卖出')+' '+symbol);
  const disabled=opening||!!stage||submitted||(!!wallet&&(exchange.preparationOnly&&!!review||!review&&!quoteError))||(!wallet&&account.state==='ready'&&!exchange.walletError);
  const presets:[string,string][]=buying?[20,50,100,250].map(value=>[value+' CKB',String(value)])
    :[25,50,75,100].map(value=>[value+'%',formatTokenAmount((data?.curve&&held&&held.custody>=held.wallet?held.custody:sellable)*BigInt(value)/100n,decimals)]);

  return <>
    <header className="preview-market">
      <div className="preview-identity"><TokenMark symbol={symbol}/>
        <div><h1>{symbol} / CKB</h1><p>{market.name}</p></div>
      </div>
      <dl className="preview-prices xc-prices">
        <Metric label={t('Buy price','买入价')} value={price(ask)} unit="CKB" tone="mint"/>
        <Metric label={t('Sell price','卖出价')} value={price(bid)} unit="CKB" tone="sell"/>
        <Metric label={t('24h change','24 小时涨跌')} value={changeText(data?.changeBps)} tone={data?.changeBps?data.changeBps>0?'mint':'sell':undefined}/>
        <Metric label={t('24h volume','24 小时成交额')} value={data?ckbText(data.volume24h,2):'—'} unit="CKB"/>
      </dl>
    </header>
    <div className="preview-layout">
      <div className="preview-market-column preview-chart-column">
        <PreviewChart market={null} zh={zh} loading={view.loading} stale={!data} observed={data&&{symbol,decimals,executions:data.executions}}/>
        {data&&(data.asks.length>0||data.bids.length>0)&&<OrderBook view={data} symbol={symbol} decimals={decimals}/>}
        {orders.length>0&&<section className="preview-card" aria-labelledby="xc-open-orders"><div className="preview-card-heading"><h2 id="xc-open-orders">{t('Your open orders','你的挂单')}</h2><Link href="/portfolio?manage=maker">{t('All orders','全部订单')}</Link></div>
          <OrderList rows={orders} exchange={exchange} action={action}/></section>}
        <RecentTrades market={null} zh={zh} loading={view.loading} observed={{symbol,decimals,executions:data?.executions??[]}}/>
      </div>
      <div className="preview-market-column preview-ticket-column">
        <section className="preview-card preview-ticket" data-side={side} aria-labelledby="preview-ticket-title">
          <div className="preview-card-heading"><h2 id="preview-ticket-title">{t('Trade','交易')}</h2>
            <div className="xc-modes" role="group" aria-label={t('Order type','订单类型')}>{(['market','limit'] as const).map(option=><button type="button" key={option} disabled={!!stage} aria-pressed={mode===option}
              onClick={()=>{setMode(option);setBudget('');setSelling('');}}>{option==='market'?t('Market','市价'):t('Limit','限价')}</button>)}</div></div>
          {mode==='limit'?<LimitTicket exchange={exchange} market={market} marketPrice={data?.price===undefined?undefined:BigInt(data.price)} held={held} action={action}/>:<>
          <div className="preview-segment" role="group" aria-label={t('Trade side','交易方向')}>
            {(['buy','sell'] as const).map(option=><button type="button" key={option} disabled={!!stage} aria-pressed={side===option} onClick={()=>setSide(option)}>{option==='buy'?t('Buy','买入'):t('Sell','卖出')}</button>)}
          </div>
          <div className="preview-wells">
            <label className="preview-well preview-editable">
              <span>{buying?t('You pay (budget)','支付预算'):t('You sell','卖出')}</span>
              <span className="preview-well-row">
                <input aria-invalid={invalid} inputMode="decimal" autoComplete="off" maxLength={30} value={input} placeholder="0" disabled={!!stage} onChange={event=>setInput(event.target.value)}/>
                <span className="preview-token"><TokenMark symbol={buying?'CKB':symbol}/>{buying?'CKB':symbol}</span>
              </span>
            </label>
            <div className="preview-presets" role="group" aria-label={t('Quantity presets','数量预设')}>
              {presets.map(([name,value])=><button type="button" key={name} disabled={!!stage||value==='0'} onClick={()=>setInput(value)}>{name}</button>)}
              {buying&&<button type="button" disabled={!!stage||maximum<=0n} onClick={()=>setInput(formatTokenAmount(maximum,8))}>{t('Max','最大')}</button>}
            </div>
            <div className="preview-well preview-estimate">
              <span>{shown?t('You receive','你将收到'):t('You receive (estimated)','预计收到')}</span>
              <div className="preview-well-row">
                <output>{buying?(quantity===undefined?'—':amountText(quantity,decimals)):(total===undefined||total<=0n?'—':ckbText(total))}</output>
                <span className="preview-token"><TokenMark symbol={buying?symbol:'CKB'}/>{buying?symbol:'CKB'}</span>
              </div>
            </div>
          </div>
          <div className="preview-ticket-details">
            {wallet&&(buying?<p>{t('Spendable CKB','可用 CKB')} <strong>{held?ckbText(held.capacity,2)+' CKB':balances.error?t('Unavailable','不可用'):'…'}</strong></p>
              :<p>{t('Your balance','你的余额')} <strong>{held?amountText(owned,decimals)+' '+symbol:balances.error?t('Unavailable','不可用'):'…'}</strong></p>)}
            {!buying&&held&&held.custody>0n&&held.wallet>0n&&<p>{t('In Brant / in wallet','Brant 内 / 钱包内')} <strong>{amountText(held.custody,decimals)} / {amountText(held.wallet,decimals)}</strong></p>}
            <p>{t('Average price','平均成交价')} <strong>{gross!==undefined&&quantity?price(gross*scale/quantity)+' CKB / '+symbol:'—'}</strong></p>
            <p>{t('Price impact','价格影响')} <strong>{impact===undefined?'—':(impact/100).toLocaleString(locale,{maximumFractionDigits:2})+'%'}</strong></p>
            <p>{t('Trade fee','交易手续费')} <strong>{tradeFee===undefined?'—':ckbText(tradeFee)+' CKB'}</strong></p>
            <p>{t('Network fee','网络费用')} <strong>{networkFee===undefined?'—':ckbText(networkFee,8)+' CKB'}</strong></p>
            {buying&&<p className="preview-total">{t('Total to pay','应付总额')} <strong>{total===undefined?'—':ckbText(total)+' CKB'}</strong></p>}
            {buying&&occupied>0n&&<p>{t('Also held with your tokens (returned when you sell them all)','另需随代币存放（全部卖出后退回）')} <strong>{ckbText(occupied,2)} CKB</strong></p>}
          </div>
          {buying&&route&&amount>0n&&unused>amount/50n&&unused>2n*feeAllowance&&<p className="preview-note" role="status">{t(
            `Only ${amountText(quantity??0n,decimals)} ${symbol} is available at listed prices. The remaining ${ckbText(unused,2)} CKB stays in your wallet.`,
            `当前挂单仅可买入 ${amountText(quantity??0n,decimals)} ${symbol}，剩余 ${ckbText(unused,2)} CKB 留在钱包中。`)}</p>}
          {impact!==undefined&&impact>=1000&&<div role="status" className="preview-impact-warning"><strong>{t('High price impact','价格影响较高')}</strong>
            <p>{t('The average price is at least 10% away from the best price. A smaller trade gets a better price.','平均成交价与最优价相差至少 10%，减小数量可获得更好价格。')}</p></div>}
          {invalid&&<p className="preview-note" role="alert">{t('Enter a valid amount.','请输入有效数量。')}</p>}
          {tooMuch&&<p className="preview-note" role="alert">{copy(locale,'insufficientTokens')}</p>}
          {split&&<p className="preview-note" role="status">{t(`Your ${symbol} is in two places. Sell up to ${amountText(sellable,decimals)} in one trade.`,`你的 ${symbol} 分别存放在两处，单笔最多可卖出 ${amountText(sellable,decimals)}。`)}</p>}
          {data&&amount>0n&&!route&&!invalid&&!tooMuch&&!split&&<p className="preview-note" role="status">{noRoute(data,buying,t)}</p>}
          <button type="button" className="preview-action" data-sell={!!wallet&&!buying&&!quoteError} data-connect={!wallet} disabled={disabled} aria-busy={!!wallet&&!!progress} onClick={()=>void submit()}>
            {wallet&&progress&&<span className="preview-action-spinner" aria-hidden="true"/>}{label}</button>
          {(stage||submitted)&&<TradeProgress zh={zh} uncertain={false} status={stage==='checking'?'preparing':stage==='wallet'?'awaiting-wallet':stage==='submitting'?'broadcasting':'submitted'}/>}
          {(problem||quoteError)&&<p className="preview-note" role="alert">{problem||quoteError}</p>}
          </>}
          {wallet&&balances.error&&!held&&<p className="preview-note" role="alert">{t('Your balance could not be checked.','无法检查你的余额。')} <button type="button" onClick={balances.refresh}>{copy(locale,'retry')}</button></p>}
          {view.error&&<p className="preview-note" role="alert">{data?t('Prices are not refreshing right now.','价格暂时无法刷新。'):t('This market could not be loaded.','无法加载此市场。')} <button type="button" onClick={view.refresh}>{copy(locale,'retry')}</button></p>}
          <div className="xc-stack"><TransactionStatus exchange={exchange}/></div>
        </section>
        <MarketDetails view={data} market={market} refresh={view.refresh}/>
      </div>
    </div>
    <ActionSheet action={action} exchange={exchange}/>
  </>;
}

const price=(value:string|bigint|undefined)=>value===undefined?'—':ckbText(value,8);
export const changeText=(bps?:number)=>bps===undefined?'—':(bps>0?'+':'')+(bps/100).toFixed(2)+'%';

function safeRoute(view:MarketView,market:ExchangeMarket,side:'buy'|'sell',amount:bigint,held?:{wallet:bigint;custody:bigint}){
  try{return bestRoute({side,amount,curve:view.curve,curveFees:market.collectorFees,asks:view.asks,bids:view.bids,custody:held?.custody,wallet:held?.wallet});}
  catch{return undefined;}
}
function tradeRequest(market:ExchangeMarket,route:TradeRoute,side:'buy'|'sell',gross:bigint,referral?:{txHash:string;index:string}){
  if(route.venue==='curve')return {action:'operation',operation:{action:'curveTrade',initialization:market.source.txHash,collectorFees:market.collectorFees,
    quantity:route.quantity.toString(),side,referral:market.collectorFees?referral:undefined,maxGross:side==='buy'?gross.toString():undefined}};
  return {action:'sweep',type:market.type,book:route.venue,side:side==='buy'?'ask':'bid',referral:route.venue.endsWith('Fee')?referral:undefined,
    fills:route.fills.map(fill=>({...fill,positions:fill.positions.map(row=>({...row,quantity:row.quantity.toString()}))}))};
}
/** A community link sets this once. It costs the trader nothing extra. */
function useReferral(){
  const [value,setValue]=useState<{txHash:string;index:string}>();
  useEffect(()=>{
    try{
      const link=new URLSearchParams(window.location.search).get('ref');
      if(link){parsePoint(link);sessionStorage.setItem('brant.exchange.referral',link);}
      const saved=sessionStorage.getItem('brant.exchange.referral');
      if(saved)setValue(parsePoint(saved));
    }catch{sessionStorage.removeItem('brant.exchange.referral');}
  },[]);
  return value;
}
function noRoute(view:MarketView,buying:boolean,t:(en:string,cn:string)=>string){
  if(buying)return view.asks.length||view.curve&&view.curve.inventory>0n?t('This amount is too small to trade.','该数量过小，无法成交。'):t('Nothing is for sale right now.','目前没有可买入的代币。');
  return view.bids.length||view.curve?t('There are not enough buyers for this amount. Try a smaller one.','买单不足以成交该数量，请减小数量。'):t('There are no buyers right now.','目前没有买家。');
}

function OrderBook({view,symbol,decimals}:{view:MarketView;symbol:string;decimals:number}){
  const {t}=useText();
  const rows=(levels:MarketView['asks'])=>{
    const merged=new Map<bigint,bigint>();
    for(const level of levels){const at=orderPrice(level.quote,level.total,decimals);merged.set(at,(merged.get(at)??0n)+level.remaining);}
    return [...merged].slice(0,8);
  };
  const asks=rows(view.asks),bids=rows(view.bids);
  const largest=[...asks,...bids].reduce((most,[,size])=>size>most?size:most,1n);
  const side=(name:string,levels:[bigint,bigint][],tone:string)=><div className="xc-book-side" data-tone={tone}>
    <h3>{name}</h3>
    <table><thead><tr><th scope="col">{t('Price (CKB)','价格（CKB）')}</th><th scope="col">{t('Amount','数量')} ({symbol})</th></tr></thead>
      <tbody>{levels.length?levels.map(([at,size])=><tr key={String(at)} style={{'--depth':Number(size*100n/largest)+'%'} as React.CSSProperties}><td>{ckbText(at,8)}</td><td>{amountText(size,decimals,4)}</td></tr>)
        :<tr><td colSpan={2}>{t('No orders','暂无订单')}</td></tr>}</tbody></table>
  </div>;
  return <section className="preview-card xc-book" aria-labelledby="xc-book-title">
    <div className="preview-card-heading"><h2 id="xc-book-title">{t('Order book','订单簿')}</h2></div>
    <div className="xc-book-sides">{side(t('Buyers','买单'),bids,'buy')}{side(t('Sellers','卖单'),asks,'sell')}</div>
  </section>;
}

function MarketDetails({view,market,refresh}:{view?:MarketView;market:ExchangeMarket;refresh:()=>void}){
  const {t,locale}=useText(),{symbol,decimals}=market,curve=view?.curve;
  const sold=curve?curve.terms.supply-curve.inventory:0n,percent=curve?Number(sold*10_000n/curve.terms.supply)/100:0;
  const tokens=(levels:MarketView['asks'])=>levels.reduce((sum,level)=>sum+level.remaining,0n);
  return <section className="preview-card preview-state" aria-labelledby="preview-state-title">
    <div className="preview-card-heading"><h2 id="preview-state-title">{t('Market details','市场详情')}</h2>
      <button type="button" onClick={refresh}><RefreshIcon/>{t('Refresh','刷新')}</button></div>
    {curve&&<div className="xc-sold"><div><span>{t('Sold','已售出')}</span><strong>{percent.toLocaleString(locale,{maximumFractionDigits:2})}%</strong></div>
      <progress aria-label={t('Share of supply sold','已售出比例')} max={100} value={percent}/></div>}
    <dl>
      {curve?<>
        <Metric label={t('Tokens for sale','市场可用库存')} value={amountText(curve.inventory,decimals,2)} unit={symbol} detail={t('Total supply ','总供应量 ')+amountText(curve.terms.supply,decimals,2)}/>
        <Metric label={t('CKB reserve','可用曲线储备')} value={ckbText(curve.reserve,2)} unit="CKB" detail={t('Available to pay sellers','可支付给卖家')}/>
        <Metric label={t('Market value','市值')} value={view?.price?ckbText(BigInt(view.price)*curve.terms.supply/tokenScale(decimals),2):'—'} unit="CKB" detail={t('Price × total supply','价格 × 总供应量')}/>
        <Metric label={t('Holders in Brant','Brant 内持有者')} value={String(curve.holders)}/>
      </>:<>
        <Metric label={t('Tokens for sale','市场可用库存')} value={view?amountText(tokens(view.asks),decimals,2):'—'} unit={symbol} detail={view&&t(`${view.asks.length} sell order${view.asks.length===1?'':'s'}`,`${view.asks.length} 个卖单`)}/>
        <Metric label={t('CKB waiting to buy','等待买入的 CKB')} value={view?ckbText(view.liquidity,2):'—'} unit="CKB" detail={view&&t(`${view.bids.length} buy order${view.bids.length===1?'':'s'}`,`${view.bids.length} 个买单`)}/>
      </>}
      <Metric label={t('Total volume','累计成交额')} value={view?ckbText(view.volume,2):'—'} unit="CKB" detail={view&&t(`${view.trades} trades`,`${view.trades} 笔成交`)}/>
      <Metric label={t('Last checked','最近核对')} value={view?new Date(view.refreshedAt).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—'} detail={t('Read from CKB','读取自 CKB')}/>
    </dl>
    <p className="xc-links"><Link href={`/portfolio?manage=maker&asset=${market.id}`}>{t('Provide liquidity with a vault','使用金库提供流动性')}</Link>
      {originalMarket(market.id)&&<Link href={'/market/'+originalMarket(market.id)}>{t(`Trade ${symbol} in its original market`,`在原市场交易 ${symbol}`)}</Link>}</p>
    <details className="preview-funding"><summary>{t('Token identity','代币信息')}</summary>
      <p>{t('Token ID','代币 ID')} <code>{market.id}</code></p>
      <p><a href={explorer(market.source.txHash)} target="_blank" rel="noreferrer">{market.kind==='launch'?t('Launch transaction','发行交易'):t('Verified source transaction','已验证的来源交易')}</a></p>
      {market.kind!=='launch'&&<p>{t('The name and ticker were supplied by the person who listed this token.','名称和代币符号由上架者提供。')}</p>}
    </details>
  </section>;
}
