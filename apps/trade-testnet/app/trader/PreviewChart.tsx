"use client";

import {useEffect, useMemo, useRef, useState} from 'react';
import {CandlestickSeries, ColorType, HistogramSeries, createChart, type LogicalRange, type Time, type UTCTimestamp, type WhitespaceData} from 'lightweight-charts';
import type {MarketData, TradeEvent} from './types';
import {buildVerifiedPriceSeries, intervals, executionKey, type PriceBar, type Timeframe} from './verified-price-series';
import {formatCkb} from './rpc';
import {chartColors,useThemeKey} from '../design/chart-theme';
import {ExternalIcon,RefreshIcon} from '../design/icons';
import {formatTokenAmount,tokenScale} from '../../lib/v2-engine/denomination';


const ckb = (value: bigint) => Number(value) / 1e8;
const timestamp = (time: number) => time as UTCTimestamp;

const maxWhitespacePoints = 240;

function timelineWhitespace(bars: PriceBar[], frame: Timeframe): WhitespaceData<UTCTimestamp>[] {
  const interval = intervals[frame];
  const first = bars[0].time;
  const last = bars[bars.length - 1].time;
  const stride = interval * Math.max(1, Math.ceil((last - first) / interval / maxWhitespacePoints));
  const populated = new Set(bars.map(bar => bar.time));
  const points: WhitespaceData<UTCTimestamp>[] = [];
  for (let time = first + stride; time < last; time += stride) {
    if (!populated.has(time)) points.push({time: timestamp(time)});
  }
  return points;
}

export type ObservedExecution = {timestampMs:string;gross:string;amount:string;side?:'buy'|'sell';txHash?:string};
export type ObservedMarket = {symbol:string;decimals:number;executions:readonly ObservedExecution[]};

function observedSeries(rows:readonly ObservedExecution[],decimals:number,frame:Timeframe){
  const bars:PriceBar[]=[];
  const scale=tokenScale(decimals), interval=intervals[frame];
  for(const row of rows){
    const amount=BigInt(row.amount),gross=BigInt(row.gross);
    if(amount<=0n||gross<=0n)continue;
    const time=Math.floor(Number(row.timestampMs)/1000/interval)*interval;
    if(!Number.isFinite(time)||time<=0)continue;
    const price=gross*scale/amount;
    const last=bars.at(-1), buys=row.side==='buy'?1:0, sells=row.side==='sell'?1:0;
    if(last?.time===time){
      last.buys+=buys;last.sells+=sells;
      last.close=price;last.volume+=gross;last.quantity+=amount;
      if(price>last.high)last.high=price;
      if(price<last.low)last.low=price;
    }else bars.push({time,open:price,high:price,low:price,close:price,volume:gross,quantity:amount,buys,sells});
  }
  return bars.length?{bars,latest:bars.at(-1)!.close}:null;
}

export default function PreviewChart({market, zh, loading, stale, observed}: {
  market: MarketData | null; zh: boolean; loading: boolean; stale: boolean;
  observed?:ObservedMarket;
}) {
  const [frame, setFrame] = useState<Timeframe>('4h');
  const [hover, setHover] = useState<PriceBar | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const themeKey = useThemeKey();
  const ranges = useRef(new Map<Timeframe, {range: LogicalRange; times: number[]}>());
  const reset = useRef<() => void>(() => {});
  const executions=observed?.executions, observedDecimals=observed?.decimals??0;
  const series = useMemo(() => executions ? observedSeries(executions,observedDecimals,frame)
    : market && buildVerifiedPriceSeries(market, frame), [market, frame, executions, observedDecimals]);
  const symbol=observed?.symbol??market?.token.symbol??'Token';
  const decimals=observed?.decimals??market?.token.decimals??0;
  const locale = zh ? 'zh-CN' : 'en';
  const utc = useMemo(() => new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
  }), [locale]);

  useEffect(() => {
    const element = plot.current;
    if (!element || !series) return;
    const colors = chartColors(), up = colors.up, down = colors.down;
    const chart = createChart(element, {
      autoSize: true,
      layout: {
        attributionLogo: false, background: {type: ColorType.Solid, color: colors.bg},
        panes: {enableResize: false, separatorColor: colors.axis}, textColor: colors.text, fontFamily: getComputedStyle(element).fontFamily, fontSize: 12,
      },
      localization: {locale, timeFormatter: (time: Time) => typeof time === 'number' ? utc.format(time * 1000) + ' UTC' : ''},
      grid: {vertLines: {color: colors.grid}, horzLines: {color: colors.grid}},
      rightPriceScale: {borderVisible: false, minimumWidth: 59},
      timeScale: {borderVisible: false, timeVisible: true, secondsVisible: false, allowBoldLabels: false, rightOffsetPixels: 18, maxBarSpacing: 52, minBarSpacing: 4, lockVisibleTimeRangeOnResize: true, ignoreWhitespaceIndices: false},
      crosshair: {horzLine: {labelVisible: false}},
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: up, downColor: down, borderVisible: false, wickUpColor: up, wickDownColor: down,
      lastValueVisible: false, priceLineVisible: false,
      priceFormat: {type: 'custom', minMove: 0.00000001, formatter: (price: number) => price.toLocaleString(locale,{maximumFractionDigits:8})},
    });
    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: {type: 'volume'}, lastValueVisible: false, priceLineVisible: false,
    }, 1);
    chart.panes()[0].setStretchFactor(0.77);
    chart.panes()[1].setStretchFactor(0.23);
    volume.priceScale().applyOptions({scaleMargins:{top:0.12,bottom:0}});
    const whitespace = timelineWhitespace(series.bars, frame);
    candles.setData([...whitespace, ...series.bars.map(bar => ({
      time: timestamp(bar.time), open: ckb(bar.open), high: ckb(bar.high), low: ckb(bar.low), close: ckb(bar.close),
    }))].sort((a,b) => a.time - b.time));
    volume.setData([...whitespace, ...series.bars.map(bar => ({
      time: timestamp(bar.time), value: ckb(bar.volume), color: bar.close >= bar.open ? colors.upVolume : colors.downVolume,
    }))].sort((a,b) => a.time - b.time));
    if (series.latest !== null) candles.createPriceLine({
      price: ckb(series.latest), color: up, lineWidth: 1, lineStyle: 2, axisLabelVisible: false,
    });
    const byTime = new Map(series.bars.map(bar => [bar.time, bar]));
    chart.subscribeCrosshairMove(({time}) => setHover(typeof time === 'number' ? byTime.get(time) ?? null : null));
    const scale = chart.timeScale();
    const times = [...series.bars.map(bar => bar.time), ...whitespace.map(point => point.time)].sort((a,b) => a - b);
    const fit = () => {
      // Keep long timelines navigable at the minimum readable candle spacing.
      const visible = Math.min(times.length, Math.max(1, Math.floor(scale.width() / 4) - 2));
      scale.setVisibleLogicalRange({from: times.length - visible - 1, to: times.length - 0.5});
    };
    reset.current = fit;
    const saved = ranges.current.get(frame);
    if (saved) {
      const followingLatest = saved.range.to >= saved.times.length - 1;
      const anchor = Math.max(0, Math.min(saved.times.length - 1, Math.floor(saved.range.from)));
      const currentAnchor = times.findIndex(time => time >= saved.times[anchor]);
      const shift = followingLatest ? times.length - saved.times.length : Math.max(0, currentAnchor) - anchor;
      scale.setVisibleLogicalRange({from: saved.range.from + shift, to: saved.range.to + shift});
    } else fit();
    return () => {
      const range = scale.getVisibleLogicalRange();
      if (range) ranges.current.set(frame, {range, times});
      reset.current = () => {};
      chart.remove();
    };
  }, [series, locale, utc, frame, themeKey]);

  const active = series && (hover && series.bars.includes(hover) ? hover : series.bars.at(-1));
  return (
    <section className="preview-card preview-chart" aria-labelledby="preview-chart-title">
      <div className="preview-card-heading">
        <h2 id="preview-chart-title">{zh ? '价格图表' : 'Price chart'}</h2>
        {series && <button className="preview-chart-fit" type="button" onClick={() => reset.current()}><RefreshIcon/>{zh ? '重置视图' : 'Reset view'}</button>}
      </div>
      <div className="preview-chart-toolbar">
        <p id="preview-price-basis">{observed ? (zh?'已确认成交均价':'Confirmed execution prices')
          : (zh ? '已验证交易形成的边际买入价' : 'Marginal Buy price from verified trades')}</p>
        <div className="preview-chart-tabs" aria-label={zh ? '时间周期' : 'Timeframe'}>
          {(Object.keys(intervals) as Timeframe[]).map(item => <button key={item} type="button" aria-pressed={frame === item} onClick={() => {setHover(null); setFrame(item);}}>{item}</button>)}
        </div>
      </div>
      {series && active ? <>
        <div className="preview-candle-readout" aria-label={zh ? '蜡烛图数据' : 'Candle details'}>
          <span>{utc.format(active.time * 1000)} UTC</span>
          <span>{zh ? '开' : 'O'} <b>{formatCkb(active.open)}</b> · {zh ? '高' : 'H'} <b>{formatCkb(active.high)}</b> · {zh ? '低' : 'L'} <b>{formatCkb(active.low)}</b> · {zh ? '收' : 'C'} <b>{formatCkb(active.close)}</b> CKB/{symbol}</span>
          <span>{zh ? '成交量' : 'Volume'} <b>{formatCkb(active.volume)} CKB</b> · {active.buys+active.sells>0&&<>{active.buys} {zh ? '笔买入' : 'Buy'} / {active.sells} {zh ? '笔卖出' : 'Sell'} · </>}{formatTokenAmount(active.quantity,decimals)} {symbol}</span>
        </div>
        <div className="preview-plot-wrap">
          {series.latest !== null && <span className="preview-current-price">{observed ? (zh ? '最近成交' : 'Last trade') : stale ? (zh ? '上次验证' : 'Last verified') : (zh ? '当前' : 'Current')} · {formatCkb(series.latest)} CKB/{symbol}</span>}
          
          <div ref={plot} className="preview-plot" role="img" aria-label={zh ? '价格蜡烛图和成交量' : 'Price candles and volume'} aria-describedby="preview-price-basis"/>
        </div>
      </> : <div className="preview-plot preview-empty" role="status">{loading ? (zh ? '正在验证市场…' : 'Verifying market…') : observed&&!stale ? <span className="preview-empty-copy"><strong>{zh?'暂无成交':'No trades yet'}</strong>{zh?'首笔确认的成交会显示在这里。':'The chart starts with the first confirmed trade.'}</span> : (zh ? '已验证价格历史暂不可用' : 'Verified price history unavailable')}</div>}
      <footer>
        <span>{series && series.bars.length <= 3 ? (zh ? '成交较少，空白周期无蜡烛 · 成交量以 CKB 计' : 'Sparse history · blank intervals have no candles · Volume in CKB') : (zh ? '成交量 · CKB · UTC' : 'Volume · CKB · UTC')}</span>
        <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">Lightweight Charts™ by TradingView</a>
      </footer>
    </section>
  );
}

export function RecentTrades({market, zh, observed, loading}: {market: MarketData | null; zh: boolean; observed?: ObservedMarket; loading?: boolean}) {
  const symbol = observed?.symbol ?? market?.token.symbol ?? 'Token';
  const decimals = observed?.decimals ?? market?.token.decimals ?? 0;
  const locale = zh ? 'zh-CN' : 'en';
  const rows = observed ? observed.executions.slice(-6).reverse().map((row,index)=>({hash:row.txHash??'',side:row.side,quantity:row.amount,
    amountShannons:row.gross,timestampMs:row.timestampMs,key:(row.txHash??'')+index}))
    : market?.historyState === 'verified' ? market.history.filter(event => event.status === 'confirmed').slice(-6).reverse().map(event=>({...event,key:executionKey(event)})) : [];
  return <section className="preview-card preview-recent" aria-labelledby="preview-recent-title">
    <div className="preview-card-heading">
      <h2 id="preview-recent-title">{zh ? '最近成交' : 'Recent trades'}</h2>
      <a href="/activity">{zh ? '查看活动' : 'View activity'}<ExternalIcon/></a>
    </div>
    {rows.length ? <table role="table">
      <thead><tr>{(zh ? ['时间','方向','数量','金额','成交均价','交易'] : ['Time','Side','Quantity','Amount','Average price','Transaction']).map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody role="rowgroup">{rows.map(event => {
        const date = new Date(Number(event.timestampMs));
        return <tr role="row" key={event.key}>
          <td role="cell"><time dateTime={date.toISOString()}>{date.toLocaleString(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time></td>
          <td role="cell" data-tone={event.side && (event.side === 'buy' ? 'mint' : 'sell')}>{!event.side ? '—' : event.side === 'buy' ? (zh ? '买入' : 'Buy') : (zh ? '卖出' : 'Sell')}</td>
          <td role="cell">{formatTokenAmount(BigInt(event.quantity),decimals)} {symbol}</td>
          <td role="cell">{formatCkb(event.amountShannons)} CKB</td>
          <td role="cell">{averagePrice(event,decimals).toLocaleString(locale,{maximumFractionDigits:8})} CKB/{symbol}</td>
          <td role="cell"><a aria-label={(zh ? '交易浏览器 ' : 'Transaction explorer ') + event.key} href={'https://pudge.explorer.nervos.org/transaction/' + event.hash} target="_blank" rel="noreferrer"><ExternalIcon/></a></td>
        </tr>;
      })}</tbody>
    </table> : <p className="preview-chart-caption">{observed ? (loading ? (zh?'正在加载成交…':'Loading trades…') : (zh?'暂无成交':'No trades yet')) : (zh ? '暂无已验证成交记录' : 'Verified trades unavailable')}</p>}
  </section>;
}

function averagePrice(event: Pick<TradeEvent,'amountShannons'|'quantity'>, decimals: number) {
  return ckb(BigInt(event.amountShannons)) * Number(tokenScale(decimals)) / Number(event.quantity);
}
