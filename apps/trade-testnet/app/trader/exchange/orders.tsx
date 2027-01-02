"use client";

import {useEffect,useState} from 'react';
import Link from 'next/link';
import {ccc} from '@ckb-ccc/core';
import {copy} from '../copy';
import {formatTokenAmount,orderPrice,parseTokenAmount,tokenScale} from '../../../lib/v2-engine/denomination';
import type {ExchangeMarket} from '../../../lib/v2-engine/exchange-catalog';
import {amountText,ckbText,isVault,pointText,useText,type Holdings,type Position} from './client';
import type {Exchange} from './use-exchange';
import {costRows,type Action,type SummaryRow} from './Status';

type Side='ask'|'bid';
type Market=Pick<ExchangeMarket,'id'|'symbol'|'decimals'>&{type:unknown};
export const unit=100_000_000n;
/** CKB a wallet must keep so its change can exist on chain. */
export const changeFloor=65n*unit;

/** CKB that keeps an order on chain: its cell header, contract lock, token type and balance. It comes back on closing. */
export function orderDeposit(type:unknown,vault:boolean){
  const token=ccc.Script.from(type as ccc.ScriptLike);
  return BigInt(8+(vault?66:67)+token.occupiedSize+16)*unit;
}
/** Exact amounts for one price level, or nothing while the form is incomplete. */
export function readLevel(price:string,amount:string,decimals:number){
  try{
    const quantity=parseTokenAmount(amount.replace(/,/g,''),decimals),each=parseTokenAmount(price.replace(/,/g,''),8),quote=quantity*each/tokenScale(decimals);
    return quantity>0n&&quote>0n?{quantity,quote,price:each}:undefined;
  }catch{return undefined;}
}

/** Buy or sell at a chosen price. The order waits on CKB until someone takes it. */
export function LimitTicket({exchange,market,marketPrice,held,action}:{exchange:Exchange;market:ExchangeMarket;marketPrice?:bigint;
  held?:{capacity:bigint;wallet:bigint;custody:bigint};action:Action}){
  const {t,locale}=useText(),{wallet,account}=exchange,{symbol,decimals}=market,scale=tokenScale(decimals);
  const [side,setSide]=useState<'buy'|'sell'>('buy'),[price,setPrice]=useState(''),[amount,setAmount]=useState('');
  const buying=side==='buy',level=readLevel(price,amount,decimals),deposit=orderDeposit(market.type,false);
  const spendable=held?held.capacity-deposit-changeFloor:0n,each=readLevel(price,'1',decimals)?.price;
  const most=!held?0n:!buying?held.wallet:each&&spendable>0n?spendable*scale/each:0n;
  const short=!!held&&!!level&&(buying?level.quote>spendable:level.quantity>held.wallet||spendable<0n);
  const confirmed=exchange.active?.state==='confirmed'?exchange.active.id:'';
  useEffect(()=>{if(confirmed)setAmount('');},[confirmed]);
  const away=level&&marketPrice?Number((level.price-marketPrice)*10_000n/marketPrice)/100:undefined;
  const crosses=away!==undefined&&(buying?away>1:away<-1);
  const place=()=>action.start('limit',async()=>{
    const row=readLevel(price,amount,decimals);
    if(!row)throw Error(t('Enter a price and an amount.','请填写价格和数量。'));
    const review=await exchange.prepare({action:'operation',operation:{action:'post',book:'standaloneFee',type:market.type,
      levels:[{side:buying?'bid':'ask',quantity:row.quantity.toString(),quote:row.quote.toString()}]}});
    const text=amountText(row.quantity,decimals,8)+' '+symbol,at=ckbText(row.price,8)+' CKB';
    return {title:buying?t(`Buy ${symbol} at your price`,`按你的价格买入 ${symbol}`):t(`Sell ${symbol} at your price`,`按你的价格卖出 ${symbol}`),review,
      confirm:t('Place order','提交挂单'),done:t('Order placed.','挂单已提交。'),rows:[
        [buying?t('You buy','买入'):t('You sell','卖出'),text,true],[t(`Price per ${symbol}`,`每个 ${symbol} 的价格`),at],
        [buying?t('You pay when it fills','成交时支付'):t('You receive when it fills','成交时收到'),ckbText(row.quote,8)+' CKB'],
        [t('Refundable deposit','可退还押金'),ckbText(BigInt(review.deposited??0)-(buying?row.quote:0n),8)+' CKB'],...costRows(review,exchange,t)],
      note:t('The order waits on CKB until someone takes it. Close it at any time to get back the deposit and whatever has not traded.','订单会留在 CKB 上等待成交。你可随时关闭订单，取回押金和未成交的部分。')};
  });
  return <form className="xc-limit" data-side={side} onSubmit={event=>{event.preventDefault();if(!wallet)account.connect();else void place();}}>
    <div className="preview-segment" role="group" aria-label={t('Order side','订单方向')}>
      {(['buy','sell'] as const).map(option=><button type="button" key={option} aria-pressed={side===option} onClick={()=>{setSide(option);setAmount('');}}>{option==='buy'?t('Buy','买入'):t('Sell','卖出')}</button>)}</div>
    <div className="preview-wells">
      <label className="preview-well preview-editable"><span>{t(`Price per ${symbol}`,`每个 ${symbol} 的价格`)}</span>
        <span className="preview-well-row"><input inputMode="decimal" autoComplete="off" maxLength={30} placeholder="0" value={price} onChange={event=>setPrice(event.target.value)}/><span className="preview-token">CKB</span></span></label>
      {marketPrice!==undefined&&<div className="preview-presets"><button type="button" onClick={()=>setPrice(formatTokenAmount(marketPrice,8))}>{t('Use market price','使用市场价')} · {ckbText(marketPrice,8)}</button></div>}
      <label className="preview-well preview-editable"><span>{t('Amount','数量')}</span>
        <span className="preview-well-row"><input inputMode="decimal" autoComplete="off" maxLength={30} placeholder="0" value={amount} onChange={event=>setAmount(event.target.value)}/><span className="preview-token">{symbol}</span></span></label>
      <div className="preview-presets" role="group" aria-label={t('Quantity presets','数量预设')}>{[25,50,75,100].map(part=><button type="button" key={part} disabled={most<=0n}
        onClick={()=>setAmount(formatTokenAmount(most*BigInt(part)/100n,decimals))}>{part===100?t('Max','最大'):part+'%'}</button>)}</div>
    </div>
    <div className="preview-ticket-details">
      {wallet&&<p>{buying?t('Spendable CKB','可用 CKB'):t('In your wallet','钱包内')} <strong>{!held?'…':buying?ckbText(held.capacity,2)+' CKB':amountText(held.wallet,decimals)+' '+symbol}</strong></p>}
      <p>{buying?t('You pay when it fills','成交时支付'):t('You receive when it fills','成交时收到')} <strong>{level?ckbText(level.quote)+' CKB':'—'}</strong></p>
      <p>{t('Refundable deposit','可退还押金')} <strong>{ckbText(deposit)} CKB</strong></p>
      <p className="preview-total">{t('Leaves your wallet now','现在从钱包转出')} <strong>{level?(buying?ckbText(level.quote+deposit)+' CKB':`${amountText(level.quantity,decimals)} ${symbol} + ${ckbText(deposit)} CKB`):'—'}</strong></p>
    </div>
    {!buying&&held&&held.custody>0n&&<p className="preview-note" role="status">{t(`Limit orders use tokens in your wallet. ${amountText(held.custody,decimals)} ${symbol} is in Brant.`,`限价单使用钱包内的代币。有 ${amountText(held.custody,decimals)} ${symbol} 存放在 Brant 内。`)} <Link href="/portfolio">{t('Move to wallet','转入钱包')}</Link></p>}
    {crosses&&!short&&<p className="preview-note" role="status">{buying?t(`This is ${away!.toFixed(1)}% above the market price. A market buy may cost less.`,`该价格比市场价高 ${away!.toFixed(1)}%，市价买入可能更便宜。`)
      :t(`This is ${(-away!).toFixed(1)}% below the market price. A market sell may pay more.`,`该价格比市场价低 ${(-away!).toFixed(1)}%，市价卖出可能更划算。`)}</p>}
    {short&&<p className="preview-note" role="alert">{buying||spendable<0n?t(`You need enough CKB for the order, its ${ckbText(deposit)} CKB deposit and ${ckbText(changeFloor)} CKB left in your wallet.`,`你需要足够的 CKB 支付订单、${ckbText(deposit)} CKB 押金，并在钱包中保留 ${ckbText(changeFloor)} CKB。`):copy(locale,'insufficientTokens')}</p>}
    <button className="preview-action" data-connect={!wallet} data-sell={!!wallet&&!buying} disabled={!!wallet&&(!level||short||!!action.busy||exchange.pending)}>
      {!wallet?copy(locale,'connect'):action.busy==='limit'?t('Preparing…','正在准备…'):t('Review order','核对订单')}</button>
  </form>;
}

export function positionSummary(row:Position,symbol:string,decimals:number,t:(en:string,cn:string)=>string){
  return row.levels.map(level=>{
    const total=BigInt(level.total),left=BigInt(level.remaining);
    return {side:level.side,label:(level.side==='ask'?t('Sell','卖出'):t('Buy','买入'))+` ${amountText(left||total,decimals,4)} ${symbol} @ ${ckbText(orderPrice(BigInt(level.quote),total,decimals),8)} CKB`,
      filled:Number((total-left)*1000n/total)/10};
  });
}

/** Open and filled orders with what each one still holds, and the way to take it back. */
export function OrderList({rows,exchange,action,onEdit}:{rows:{market:Market;position:Position}[];exchange:Exchange;action:Action;onEdit?:(row:Position,market:Market)=>void}){
  const {t}=useText();
  const close=(row:Position,item:Market)=>action.start(pointText(row.root),async()=>{
    const review=await exchange.prepare({action:'operation',operation:{action:'exit',book:row.book,type:item.type,root:row.root}});
    const vault=isVault(row.book);
    return {title:vault?t('Close your vault','关闭金库'):t('Close your order','关闭订单'),review,confirm:vault?t('Close vault','关闭金库'):t('Close order','关闭订单'),done:vault?t('Vault closed.','金库已关闭。'):t('Order closed.','订单已关闭。'),rows:[
      ...(BigInt(row.tokens)>0n?[[t('Tokens returned','退回代币'),amountText(row.tokens,item.decimals,8)+' '+item.symbol,true] as SummaryRow]:[]),
      [t('CKB returned, with the deposit','退回 CKB（含押金）'),ckbText(review.released??row.capacity,8)+' CKB',true],...costRows(review,exchange,t)]};
  });
  return <ul className="xc-positions">{rows.map(({market,position})=>{
    const filled=position.levels.every(level=>BigInt(level.remaining)===0n);
    return <li key={pointText(position.outPoint)}>
      <h3>{market.symbol} {isVault(position.book)?t('vault','金库'):t('order','订单')}{filled&&' · '+t('filled','已成交')}</h3>
      <ul>{positionSummary(position,market.symbol,market.decimals,t).map((level,index)=><li key={index} data-side={level.side}><span>{level.label}</span><small>{level.filled}% {t('filled','已成交')}</small></li>)}</ul>
      <p className="xc-hint">{t('Holding','存有')} {BigInt(position.tokens)>0n&&amountText(position.tokens,market.decimals,4)+' '+market.symbol+' · '}{ckbText(position.capacity,2)} CKB</p>
      <div className="xc-asset-actions">{onEdit&&isVault(position.book)&&<button type="button" className="b-btn b-btn--sm" disabled={exchange.pending} onClick={()=>onEdit(position,market)}>{t('Edit','编辑')}</button>}
        <button type="button" className={'b-btn b-btn--sm'+(filled?' b-btn--brand':'')} disabled={!!action.busy||exchange.pending} onClick={()=>void close(position,market)}>
          {action.busy===pointText(position.root)?t('Preparing…','正在准备…'):filled?t('Collect','领取'):t('Close and withdraw','关闭并取回')}</button></div>
    </li>;})}</ul>;
}
export const openOrders=(holdings:Holdings|undefined,id?:string)=>(holdings?.assets??[]).filter(entry=>!id||entry.market.id===id)
  .flatMap(entry=>entry.positions.map(position=>({market:entry.market as Market,position})));
