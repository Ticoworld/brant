import {copy} from './copy';
import type {Locale} from '../i18n';
import {formatCkb} from './rpc';

export default function SwapInfoBoard({locale,side,impactBps,fee,price,capacity,quoteAmount,totalRequired,availableToTrade,tokenQuantity,symbol}:{locale:Locale;side:'buy'|'sell';impactBps:number|null;fee:bigint;price:string;capacity:bigint;quoteAmount:bigint;totalRequired:bigint;availableToTrade:bigint|null;tokenQuantity:bigint;symbol:string}){
  const impact=impactBps===null?'—':`${(impactBps/100).toFixed(2)}%`;
  return <section className="mt-3 rounded-[4px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3">
    <div className="flex items-center justify-between gap-4 text-[12px]"><span className="text-[var(--ink-2)]">{copy(locale,side==='buy'?'buyPrice':'sellPrice')}</span><span className="text-right font-medium tabular-nums text-[var(--ink)]">{formatCkb(price)} CKB / {symbol}</span></div>
    <div className="mt-2 flex items-center justify-between gap-4 text-[12px]"><span className="text-[var(--ink-2)]">{copy(locale,'quote')}</span><span className="text-right tabular-nums text-[var(--ink)]">{tokenQuantity===0n?'—':side==='buy'?`${tokenQuantity} ${symbol} · ${formatCkb(quoteAmount)} CKB`:`${formatCkb(quoteAmount)} CKB`}</span></div>
    <div className="mt-2 flex items-center justify-between gap-4 text-[12px]"><span className="text-[var(--ink-2)]">{copy(locale,'priceImpact')}</span><span className={`text-right tabular-nums ${impactBps!==null&&impactBps>500?'text-[var(--sell)]':'text-[var(--ink-2)]'}`}>{impact}</span></div>
    {tokenQuantity>0n&&<div className="mt-2 flex items-center justify-between gap-4 text-[12px]"><span className="text-[var(--ink-2)]">{copy(locale,'fee')}</span><span className="text-right tabular-nums text-[var(--ink)]">{formatCkb(fee)} CKB</span></div>}
    {tokenQuantity>0n&&<div className="mt-2 flex items-center justify-between gap-4 text-[11px]"><span className="text-[var(--muted)]">{copy(locale,'minimumFunding')}</span><span className="text-right tabular-nums text-[var(--muted)]">{formatCkb(capacity)} CKB</span></div>}
    {tokenQuantity>0n&&<div className="mt-2 flex items-center justify-between gap-4 border-t border-[var(--line)] pt-2 text-[11px]"><span className="text-[var(--muted)]">{copy(locale,side==='buy'?'totalRequired':'netProceeds')}</span><span className="text-right tabular-nums text-[var(--ink)]">{formatCkb(totalRequired)} CKB</span></div>}
    {availableToTrade!==null&&<div className="mt-2 flex items-center justify-between gap-4 text-[11px]"><span className="text-[var(--muted)]">{copy(locale,'availableToTrade')}</span><span className="text-right tabular-nums text-[var(--ink)]">{formatCkb(availableToTrade)} CKB</span></div>}
    <p className="mb-0 mt-2 text-[10px] text-[var(--muted)]">{copy(locale,'priceImpactHint')}</p>
  </section>;
}
