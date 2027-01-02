"use client";

import {formatTokenAmount,tokenScale} from '../../lib/v2-engine/denomination';
import Link from 'next/link';
import {useRouter, useSearchParams} from 'next/navigation';
import localFont from 'next/font/local';
import {Suspense, useEffect, useState} from 'react';
import {useLocale} from '../i18n-provider';
import {copy} from './copy';
import {formatCkb} from './rpc';
import TraderShell from './shell';
import type {MarketData} from './types';
import {useMarketData} from './use-market-data';
import {ArrowRightIcon,Formation,RefreshIcon,SearchIcon} from '../design/icons';
import './markets.css';
import {usePhase2} from '../providers';
import MarketsList from './exchange/MarketsList';
import type {ExchangeMarket} from '../../lib/v2-engine/exchange-catalog';

const geist = localFont({src:'../../node_modules/next/dist/next-devtools/server/font/geist-latin.woff2',weight:'100 900'});

export default function MarketsScreen({initialMarkets=[]}:{initialMarkets?:ExchangeMarket[]}={}) {
  return usePhase2()?<MarketsList initialMarkets={initialMarkets} fontClass={geist.className}/>:<CurveMarkets/>;
}

function CurveMarkets() {
  const query = useMarketData('pudge-xudt');
  const [catalog, setCatalog] = useState<CatalogMarket[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState(false);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  async function loadCatalog(after?: string, signal?: AbortSignal) {
    try {
      const response = await fetch('/api/markets/catalog' + (after ? '?after=' + after : ''), {signal});
      if (!response.ok) throw Error('Catalog unavailable');
      const page = await response.json();
      setCatalog(current => after ? [...current, ...page.markets] : page.markets);
      setCursor(page.next);
      setCatalogError(false);
      setCatalogLoaded(true);
    } catch {
      if (!signal?.aborted) setCatalogError(true);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadCatalog(undefined, controller.signal);
    return () => controller.abort();
  }, []);

  return <MarketsListing markets={query.data ? [query.data] : []} catalog={catalog} {...query}
    refresh={async () => {await Promise.all([query.refreshDisplay(), loadCatalog()]);}}
    catalogError={catalogError} catalogLoaded={catalogLoaded} loadMore={cursor ? () => void loadCatalog(cursor) : undefined}/>;
}

type CatalogMarket = {market: string; metadata: {name: string; ticker: string}; logo: string | null};


export function TradeEntry({ready, onlyMarket, hasChoices}: {ready: boolean; onlyMarket?: string; hasChoices: boolean}) {
  const wantsTrade = useSearchParams().get('trade') === '1';
  const router = useRouter();
  const {locale} = useLocale();
  useEffect(() => {
    if (wantsTrade && ready && onlyMarket) router.replace('/market/' + onlyMarket);
  }, [wantsTrade, ready, onlyMarket, router]);
  return wantsTrade && hasChoices && <p className="b-banner" data-tone="info" role="status">
    {locale === 'zh-CN' ? '请选择一个市场开始交易。' : 'Pick a market to start trading.'}
  </p>;
}

export function MarketsListing({markets, loading=false, error='', displayOnly=false, refresh, catalog=[], catalogError=false, catalogLoaded=false, loadMore}: {
  markets: MarketData[];
  catalog?: CatalogMarket[];
  catalogError?: boolean;
  catalogLoaded?: boolean;
  loadMore?: () => void;
  loading?: boolean;
  error?: string;
  displayOnly?: boolean;
  refresh?: () => Promise<void>;
}) {
  const {locale} = useLocale();
  const zh = locale === 'zh-CN';
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const term = search.trim().toLowerCase();
  const matchingCatalog = catalog.filter(({market,metadata}) => [market,metadata.name,metadata.ticker].some(value => value.toLowerCase().includes(term)));
  const shown = markets.filter(({id, token, pair}) => [id, token.name, token.symbol, pair].some(value => value.toLowerCase().includes(term)));
  const labels = zh
    ? ['买入价格', '卖出价格', '可用曲线储备', '可用库存']
    : ['Buy price', 'Sell price', 'CKB reserve', 'Tokens for sale'];
  const refreshListing = async () => {
    setRefreshing(true);
    try { await refresh?.(); } finally { setRefreshing(false); }
  };

  const total=markets.length+catalog.length;
  return <TraderShell wide>
    <div className={`market-discovery ${geist.className}`}>
      <header className="discovery-heading">
        <div>
          <h1>{copy(locale,'markets')}</h1>
          <p className="discovery-sub">{total === 0 && (loading || error) ? (zh ? '市场数量未知' : 'Market count unavailable') : <>{total.toLocaleString(locale)} {zh ? '个已列出市场' : total === 1 ? 'listed market' : 'listed markets'} · {zh?'Pudge 测试网':'Pudge testnet'}</>}</p>
        </div>
        <div className="discovery-controls">
          <label className="discovery-search"><span className="sr-only">{copy(locale,'search')}</span><SearchIcon/>
            <input type="search" value={search} placeholder={copy(locale,'search')} onChange={event => setSearch(event.target.value)}/>
          </label>
          {refresh && <button type="button" className="b-btn" disabled={loading || refreshing} onClick={() => void refreshListing()}>
            <RefreshIcon/>{refreshing ? (zh ? '正在刷新…' : 'Refreshing…') : error ? copy(locale,'retry') : copy(locale,'reload')}
          </button>}
        </div>
      </header>
      <Suspense fallback={null}>
        <TradeEntry ready={!loading && !error && catalogLoaded && !catalogError}
          onlyMarket={total === 1 ? markets[0]?.id ?? catalog[0]?.market : undefined} hasChoices={total > 1}/>
      </Suspense>
      <p className="discovery-how"><Formation/>{(zh ? '价格来自各市场自己的曲线，不是订单簿。链确认后，交易才算完成。' : 'Prices come from each market’s own curve, not an order book. A trade counts only once the chain confirms it.')}</p>
      <section className="discovery-list" aria-label={zh ? '市场列表' : 'Market listings'} aria-busy={loading || refreshing}>
        {shown.length > 0 && <div className="discovery-columns" aria-hidden="true">
          <span>{zh ? '市场' : 'Market'}</span>{labels.map(label => <span key={label}>{label}</span>)}<span/>
        </div>}
        {loading && shown.length === 0 && catalog.length === 0 && [0,1,2].map(i => <div key={i} className="discovery-row discovery-skeleton" aria-hidden="true"><span className="b-skeleton"/><span className="b-skeleton"/><span className="b-skeleton"/></div>)}
        {matchingCatalog.map(({market, metadata, logo}) =>
          <article key={market} className="discovery-market">
            <Link className="discovery-row discovery-catalog" href={'/market/' + market} aria-label={(zh ? '查看市场 ' : 'View market ') + metadata.ticker}>
              <div className="discovery-identity">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {logo ? <img src={logo} alt="" width={40} height={40} className="discovery-logo"/> : <span aria-hidden="true" className="discovery-token">{metadata.ticker.slice(0,1)}</span>}
                <div><h2>{metadata.ticker} / CKB</h2><p>{metadata.name}</p></div>
              </div>
              <span className="discovery-trade">{zh ? '查看市场' : 'View market'}<ArrowRightIcon/></span>
            </Link>
          </article>)}
        {loadMore && <button type="button" className="b-btn discovery-more" onClick={loadMore}>{zh ? '加载更多' : 'Load more'}</button>}
        {catalogError && <p role="status" className="discovery-error">{zh ? '代币目录暂不可用' : 'Token catalog unavailable'}</p>}
        {shown.map(market => {
          const values = [
            market.inventory === '0' ? '—' : formatCkb(BigInt(market.buyOneShannons)*tokenScale(market.token.decimals??0)),
            market.curve.sold === '0' ? '—' : formatCkb(BigInt(market.sellOneShannons)*tokenScale(market.token.decimals??0)),
            formatCkb(market.reserveShannons),
            formatTokenAmount(BigInt(market.inventory),market.token.decimals??0),
          ];
          const date = new Date(market.refreshedAt);
          const checkpoint = displayOnly || market.historyState !== 'verified';
          return <article key={market.id} className="discovery-market">
            <div className="discovery-row">
              <div className="discovery-identity">
                <span aria-hidden="true" className="discovery-token">{market.token.logo?<img src={market.token.logo} alt="" width={36} height={36}/>:market.token.symbol.slice(0,1)}</span>
                <div><h2>{market.pair}</h2><p>{market.token.name}</p></div>
              </div>
              {labels.map((label,index) => <dl key={label} className="discovery-metric" data-index={index}>
                <dt>{label}</dt><dd>{values[index]} <small>{index < 2 ? 'CKB/' + market.token.symbol : index === 3 ? market.token.symbol : 'CKB'}</small></dd>
              </dl>)}
              <Link className="discovery-trade b-btn b-btn--brand" href={'/market/'+market.id}>{copy(locale,'trade')}<ArrowRightIcon/></Link>
            </div>
            <div className="discovery-provenance">
              <span className="discovery-state" data-verified={!checkpoint}><i aria-hidden="true"/>{checkpoint ? (zh ? '使用最近快照' : 'Showing last snapshot') : (zh ? '成交记录已核对' : 'Trades checked on chain')} · {zh ? '更新于' : 'Updated'} <time dateTime={date.toISOString()}>{date.toLocaleString(locale,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</time></span>
              <details>
                <summary>{zh ? '市场来源' : 'Where this data comes from'}</summary>
                <p>{zh ? '登记显示名称' : 'Registry display name'} · {market.token.name}</p>
                <p>{zh ? '代币类型哈希' : 'Token type hash'} <code>{market.token.typeHash}</code></p>
                <p>{zh ? '快照区块' : 'Snapshot block'} {BigInt(market.tip.number).toLocaleString(locale)}</p>
                {checkpoint && <p>{zh ? '成交历史暂不可用。' : 'Trade history is temporarily unavailable.'}</p>}
              </details>
            </div>
          </article>;
        })}
        {shown.length === 0 && matchingCatalog.length === 0 && !loading && <p className="discovery-empty" role="status">
          {error ? copy(locale,'unavailable') : term ? (zh ? '已加载的市场无匹配结果' : 'No loaded markets match your search') : (zh ? '暂无已列出市场' : 'No listed markets')}
        </p>}
        {loading && shown.length === 0 && catalog.length === 0 && <p className="discovery-empty" role="status">{copy(locale,'loading')}</p>}
      </section>
      {error && markets.length > 0 && <p className="b-banner discovery-error" data-tone="warn" role="status">
        {zh ? '刷新失败。正在显示之前的市场快照。' : 'Refresh failed. Showing the previous market snapshot.'}
      </p>}
    </div>
  </TraderShell>;
}
