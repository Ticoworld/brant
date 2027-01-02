"use client";

import Link from 'next/link';
import {Suspense,useEffect,useState} from 'react';
import {TradeEntry} from '../MarketsScreen';
import TraderShell from '../shell';
import {copy} from '../copy';
import {useMarketData} from '../use-market-data';
import {ArrowRightIcon,Formation,RefreshIcon,SearchIcon} from '../../design/icons';
import {tokenScale} from '../../../lib/v2-engine/denomination';
import type {ExchangeMarket} from '../../../lib/v2-engine/exchange-catalog';
import type {MarketData} from '../types';
import {api,ckbText,parsePoint,usePolled,useText,type MarketSummary} from './client';
import {changeText} from './ExchangeTrade';
import {originalMarket} from './same-token';
import {useKeepOfflineCopy} from './offline';

type Earlier={market:string;token?:string;metadata:{name:string;ticker:string};logo:string|null};
type Stats={price?:bigint;changeBps?:number;volume24h?:bigint;liquidity?:bigint};
const day=86_400_000;

/** One list for every market. Each row reads its own live figures. */
export default function MarketsList({initialMarkets,fontClass}:{initialMarkets:ExchangeMarket[];fontClass:string}){
  const {t,locale}=useText(),[search,setSearch]=useState('');
  useKeepOfflineCopy();
  const live=usePolled(signal=>api<MarketSummary[]>({action:'markets'},signal),'markets',10_000);
  const earlier=usePolled(async signal=>{
    const rows:Earlier[]=[];
    for(let after='',page=0;page<4;page++){
      const response=await fetch('/api/markets/catalog'+(after?'?after='+after:''),{signal});
      if(!response.ok)throw Error('Catalog unavailable');
      const body=await response.json();
      rows.push(...body.markets);
      if(!body.next)break;
      after=body.next;
    }
    return rows;
  },'catalog',120_000);
  useEffect(()=>{
    const link=new URLSearchParams(window.location.search).get('ref');
    if(link)try{parsePoint(link);sessionStorage.setItem('brant.exchange.referral',link);}catch{}
  },[]);
  const everything=live.data??initialMarkets.map(market=>({market} as MarketSummary)),ids=new Set(everything.map(row=>row.market.id));
  const older=(earlier.data??[]).filter(row=>!ids.has(row.market));
  // A token with its own launch market and an order book is one market here, with both figures together.
  const launchOf=(id:string)=>originalMarket(id)??older.find(row=>row.token===id)?.market;
  const books=new Map(everything.flatMap(row=>{const id=launchOf(row.market.id);return id?[[id,row] as const]:[];})),listed=everything.filter(row=>!launchOf(row.market.id));
  const term=search.trim().toLowerCase(),match=(...values:string[])=>values.some(value=>value.toLowerCase().includes(term));
  const rows=listed.filter(({market})=>match(market.name,market.symbol,market.id)),olderRows=older.filter(row=>match(row.market,row.metadata.name,row.metadata.ticker));
  const rvk=match('RVK','Roveko','pudge-xudt'),total=listed.length+older.length+1;
  const labels=[t('Price','价格'),t('24h change','24 小时涨跌'),t('24h volume','24 小时成交额'),t('Liquidity','流动性')];
  return <TraderShell wide><div className={'market-discovery '+fontClass}>
    <header className="discovery-heading">
      <div><h1>{copy(locale,'markets')}</h1><p className="discovery-sub">{total} {t('listed markets','个已列出市场')} · {t('Pudge testnet','Pudge 测试网')}</p></div>
      <div className="discovery-controls">
        <label className="discovery-search"><span className="sr-only">{copy(locale,'search')}</span><SearchIcon/><input type="search" value={search} placeholder={copy(locale,'search')} onChange={event=>setSearch(event.target.value)}/></label>
        <button type="button" className="b-btn" onClick={live.refresh}><RefreshIcon/>{copy(locale,'reload')}</button>
        <Link className="b-btn" href="/launch?mode=import">{t('List a token','上架代币')}</Link>
      </div>
    </header>
    <Suspense fallback={null}><TradeEntry ready={false} hasChoices/></Suspense>
    <p className="discovery-how"><Formation/>{t('Trades settle on CKB. Your wallet approves every one.','交易在 CKB 上结算，每一笔都由你的钱包批准。')}</p>
    <section className="discovery-list" aria-label={t('Market listings','市场列表')}>
      <div className="discovery-columns" aria-hidden="true"><span>{t('Market','市场')}</span>{labels.map(label=><span key={label}>{label}</span>)}<span/></div>
      {rows.map(({market,error,...row})=><Row key={market.id} href={'/market/'+market.id} symbol={market.symbol} name={market.name} labels={labels} loading={!live.data&&!live.error}
        stats={{price:row.price===undefined?undefined:BigInt(row.price),changeBps:row.changeBps,volume24h:row.volume24h===undefined?undefined:BigInt(row.volume24h),liquidity:row.liquidity===undefined?undefined:BigInt(row.liquidity)}}/>)}
      {rvk&&<EarlierRow id="pudge-xudt" symbol="RVK" name="Roveko" labels={labels} book={books.get('pudge-xudt')}/>}
      {olderRows.map(row=><EarlierRow key={row.market} id={row.market} symbol={row.metadata.ticker} name={row.metadata.name} logo={row.logo} labels={labels} book={books.get(row.market)}/>)}
      {!rows.length&&!olderRows.length&&!rvk&&<p className="discovery-empty" role="status">{t('No markets match your search','没有匹配的市场')}</p>}
    </section>
    {(live.error||earlier.error)&&<p className="b-banner discovery-error" data-tone="warn" role="status">{t('Some market figures are not refreshing right now.','部分市场数据暂时无法刷新。')}
      <button type="button" className="b-btn b-btn--sm" onClick={()=>{live.refresh();earlier.refresh();}}>{copy(locale,'retry')}</button></p>}
  </div></TraderShell>;
}

function EarlierRow({id,book,...row}:{id:string;symbol:string;name:string;logo?:string|null;labels:string[];book?:MarketSummary}){
  const query=useMarketData(id),stats:Stats=query.data?earlierStats(query.data):{};
  const add=(own?:bigint,extra?:string)=>own===undefined?undefined:own+BigInt(extra??0);
  return <Row {...row} href={'/market/'+id} name={query.data?.token.name??row.name} symbol={query.data?.token.symbol??row.symbol} loading={query.loading} stats={{...stats,volume24h:add(stats.volume24h,book?.volume24h),liquidity:add(stats.liquidity,book?.liquidity)}}/>;
}
function earlierStats(market:MarketData):Stats{
  const scale=tokenScale(market.token.decimals??0),since=Date.now()-day;
  const price=market.inventory==='0'?(market.curve.sold==='0'?undefined:BigInt(market.sellOneShannons)*scale):BigInt(market.buyOneShannons)*scale;
  const trades=market.historyState==='verified'?market.history.filter(row=>row.status==='confirmed'):undefined;
  const recent=trades?.filter(row=>Number(row.timestampMs)>=since);
  const before=trades?.findLast(row=>Number(row.timestampMs)<since)??recent?.[0];
  const reference=before&&BigInt(before.amountShannons)*scale/BigInt(before.quantity);
  return {price,liquidity:BigInt(market.reserveShannons),volume24h:recent?.reduce((sum,row)=>sum+BigInt(row.amountShannons),0n),
    changeBps:recent?.length&&reference&&price!==undefined?Number((price-reference)*10_000n/reference):undefined};
}

function Row({href,symbol,name,logo,stats,labels,loading}:{href:string;symbol:string;name:string;logo?:string|null;stats:Stats;labels:string[];loading:boolean}){
  const {t,locale}=useText();
  const values=[[stats.price===undefined?'—':ckbText(stats.price,8),'CKB'],[changeText(stats.changeBps),''],
    [stats.volume24h===undefined?'—':ckbText(stats.volume24h,2),'CKB'],[stats.liquidity===undefined?'—':ckbText(stats.liquidity,2),'CKB']];
  const tone=stats.changeBps?(stats.changeBps>0?'b-up':'b-down'):undefined;
  return <article className="discovery-market"><Link className="discovery-row xc-market-row" href={href} aria-label={t('Trade ','交易 ')+symbol}>
    <div className="discovery-identity"><span aria-hidden="true" className="discovery-token">{logo?<img src={logo} alt="" width={36} height={36}/>:symbol.slice(0,1)}</span>
      <div><h2>{symbol} / CKB</h2><p>{name}</p></div></div>
    {labels.map((label,index)=><dl key={label} className="discovery-metric"><dt>{label}</dt><dd className={index===1?tone:undefined}>{loading&&values[index][0]==='—'?<span className="b-skeleton xc-skeleton"/>:<>{values[index][0]} {values[index][0]!=='—'&&<small>{values[index][1]}</small>}</>}</dd></dl>)}
    <span className="discovery-trade b-btn b-btn--brand">{copy(locale,'trade')}<ArrowRightIcon/></span>
  </Link></article>;
}
