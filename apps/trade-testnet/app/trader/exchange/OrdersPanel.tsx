"use client";

import Link from 'next/link';
import {useEffect,useState} from 'react';
import {copy} from '../copy';
import {formatTokenAmount,orderPrice} from '../../../lib/v2-engine/denomination';
import type {ExchangeBook} from '../../../lib/v2-engine/exchange-manifest';
import {amountText,ckbText,useText,type Holdings,type Point,type Position} from './client';
import type {Exchange} from './use-exchange';
import {costRows,type Action,type SummaryRow} from './Status';
import {changeFloor,openOrders,OrderList,orderDeposit,readLevel} from './orders';

type Row={id:number;side:'ask'|'bid';price:string;amount:string};
const blank=(id:number):Row=>({id,side:'ask',price:'',amount:''});

export default function OrdersPanel({exchange,holdings,error,retry,action,asset}:{exchange:Exchange;holdings?:Holdings;error:string;retry:()=>void;action:Action;asset?:string}){
  const {t,locale}=useText(),assets=holdings?.assets??[];
  const [chosen,setChosen]=useState(asset??'');
  const current=assets.find(row=>row.market.id===chosen)??assets[0],market=current?.market;
  const [rows,setRows]=useState<Row[]>([blank(0)]);
  const [fees,setFees]=useState(true);
  const [editing,setEditing]=useState<{root:Point;book:ExchangeBook;tokens:string;capacity:string}>();
  const active=exchange.active?.state==='confirmed'?exchange.active.id:'';
  useEffect(()=>{if(active){setRows([blank(0)]);setEditing(undefined);}},[active]);
  if(!holdings||!market)return <section className="portfolio-surface xc-loading" role="status">{error?<>{t('Your orders could not be read.','无法读取你的订单。')} <button type="button" className="b-btn b-btn--sm" onClick={retry}>{copy(locale,'retry')}</button></>
    :holdings?t('There are no listed tokens yet.','尚无已上架代币。'):t('Reading your orders from CKB…','正在从 CKB 读取订单…')}</section>;
  const {symbol,decimals}=market,marketPrice=current.price===undefined?undefined:BigInt(current.price);
  const book:ExchangeBook=editing?.book??(fees?'vaultFee':'vault');
  const update=(id:number,change:Partial<Row>)=>setRows(rows.map(row=>row.id===id?{...row,...change}:row));
  const levels=rows.map(row=>readLevel(row.price,row.amount,decimals));
  const totals=rows.reduce((sum,row,index)=>{const level=levels[index];if(level)row.side==='ask'?sum.tokens+=level.quantity:sum.ckb+=level.quote;return sum;},{tokens:0n,ckb:0n});
  const deposit=orderDeposit(market.type,true),complete=levels.every(Boolean);
  const shortTokens=totals.tokens>BigInt(current.tokens)+BigInt(editing?.tokens??0);
  const shortCkb=totals.ckb+deposit+changeFloor>BigInt(holdings.capacity)+BigInt(editing?.capacity??0);

  const publish=()=>action.start('publish',async()=>{
    if(!complete)throw Error(t('Enter a price and an amount for every order.','请为每个订单填写价格和数量。'));
    const review=await exchange.prepare({action:'operation',operation:{action:'post',book,type:market.type,root:editing?.root,
      levels:levels.map((level,index)=>({side:rows[index].side,quantity:level!.quantity.toString(),quote:level!.quote.toString()}))}});
    const list:SummaryRow[]=rows.map((row,index)=>[row.side==='ask'?t('Sell','卖出'):t('Buy','买入'),`${amountText(levels[index]!.quantity,decimals,8)} ${symbol} @ ${ckbText(levels[index]!.price,8)} CKB`]);
    if(editing){
      if(BigInt(editing.tokens)>0n)list.push([t('Tokens from your current vault','当前金库中的代币'),amountText(editing.tokens,decimals,8)+' '+symbol]);
      list.push([t('CKB from your current vault','当前金库中的 CKB'),ckbText(editing.capacity,8)+' CKB']);
    }
    if(totals.tokens>0n)list.push([t('Tokens put up for sale','挂出的代币'),amountText(totals.tokens,decimals,8)+' '+symbol,true]);
    if(totals.ckb>0n)list.push([t('CKB set aside to buy','用于买入的 CKB'),ckbText(totals.ckb,8)+' CKB',true]);
    list.push([t('Refundable deposit','可退还押金'),ckbText(BigInt(review.deposited??0)-totals.ckb,8)+' CKB']);
    return {title:editing?t('Update your vault','更新金库'):t('Open your vault','创建金库'),review,confirm:editing?t('Update vault','更新金库'):t('Open vault','创建金库'),
      done:editing?t('Vault updated.','金库已更新。'):t('Vault opened.','金库已创建。'),rows:[...list,...costRows(review,exchange,t)],
      note:t('Close the vault at any time to get back the deposit and everything it holds.','你可随时关闭金库，取回押金和其中的全部资产。')};
  });
  const edit=(row:Position,item:{id:string;decimals:number})=>{
    setChosen(item.id);setEditing({root:row.root,book:row.book,tokens:row.tokens,capacity:row.capacity});
    const left=row.levels.filter(level=>BigInt(level.remaining)>0n);
    setRows(left.length?left.map((level,id)=>({id,side:level.side,amount:formatTokenAmount(BigInt(level.remaining),item.decimals),
      price:formatTokenAmount(orderPrice(BigInt(level.quote),BigInt(level.total),item.decimals),8)})):[blank(0)]);
    document.getElementById('xc-order-form')?.scrollIntoView({behavior:'smooth',block:'start'});
  };
  const open=openOrders(holdings);
  return <div className="portfolio-layout">
    <section className="portfolio-surface" id="xc-order-form" aria-labelledby="xc-order-title">
      <h2 id="xc-order-title">{editing?t('Edit vault','编辑金库'):t('Open a vault','创建金库')}</h2>
      <p className="xc-hint">{t('A vault holds several buy and sell prices together, so it provides liquidity on both sides.','金库可同时容纳多个买入和卖出价位，双向提供流动性。')} {!editing&&<Link href={'/market/'+market.id}>{t('For a single order, use Limit on the market page.','如需单个订单，请在市场页面使用限价。')}</Link>}</p>
      <form className="xc-form" onSubmit={event=>{event.preventDefault();void publish();}}>
        <label>{t('Token','代币')}<select className="xc-input" value={market.id} disabled={!!editing} onChange={event=>setChosen(event.target.value)}>
          {assets.map(row=><option key={row.market.id} value={row.market.id}>{row.market.symbol} · {row.market.name}</option>)}</select>
          <span className="xc-hint">{exchange.active?.state==='submitted'&&<>{t('Funds from your last transaction return when it confirms.','上一笔交易中的资金将在确认后返回。')}<br/></>}{t('In your wallet','钱包内')} {amountText(current.tokens,decimals,4)} {symbol} · {ckbText(holdings.capacity,2)} CKB
            {marketPrice!==undefined&&<> · {t('Market price','市场价')} {ckbText(marketPrice,8)} CKB</>}</span></label>
        {rows.map((row,index)=><fieldset key={row.id} className="xc-level"><legend>{t('Order','订单')} {index+1}</legend>
          <div className="preview-segment xc-side" data-side={row.side} role="group" aria-label={t('Side','方向')}>
            <button type="button" aria-pressed={row.side==='bid'} onClick={()=>update(row.id,{side:'bid'})}>{t('Buy','买入')}</button>
            <button type="button" aria-pressed={row.side==='ask'} onClick={()=>update(row.id,{side:'ask'})}>{t('Sell','卖出')}</button></div>
          <label>{t(`Price per ${symbol} (CKB)`,`每个 ${symbol} 的价格（CKB）`)}<input className="xc-input" required inputMode="decimal" value={row.price} onChange={event=>update(row.id,{price:event.target.value})}/></label>
          <label>{t('Amount','数量')} ({symbol})<input className="xc-input" required inputMode="decimal" value={row.amount} onChange={event=>update(row.id,{amount:event.target.value})}/></label>
          <p className="xc-level-total">{t('Total','总额')} <strong>{levels[index]?ckbText(levels[index]!.quote)+' CKB':'—'}</strong>
            {marketPrice!==undefined&&!row.price&&<button type="button" onClick={()=>update(row.id,{price:formatTokenAmount(marketPrice,8)})}>{t('Use market price','使用市场价')}</button>}
            {row.side==='ask'&&!row.amount&&BigInt(current.tokens)+BigInt(editing?.tokens??0)>totals.tokens&&<button type="button" onClick={()=>update(row.id,{amount:formatTokenAmount(BigInt(current.tokens)+BigInt(editing?.tokens??0)-totals.tokens,decimals)})}>{t('Use all tokens','使用全部代币')}</button>}</p>
          {rows.length>1&&<button type="button" className="b-btn b-btn--sm b-btn--quiet" onClick={()=>setRows(rows.filter(item=>item.id!==row.id))}>{t('Remove','移除')}</button>}
        </fieldset>)}
        <button type="button" className="b-btn xc-add" onClick={()=>setRows([...rows,blank(Math.max(...rows.map(row=>row.id))+1)])}>{t('Add another price','添加价位')}</button>
        {!editing&&<details className="xc-more"><summary>{t('Vault options','金库选项')}</summary>
          <label className="xc-check"><input type="checkbox" checked={fees} onChange={event=>setFees(event.target.checked)}/>{t('Traders pay the 0.30% trade fee, which also rewards communities','交易者支付 0.30% 手续费，其中一部分奖励社区')}</label>
        </details>}
        <dl className="xc-rows">
          {totals.tokens>0n&&<div><dt>{t('Tokens put up for sale','挂出的代币')}</dt><dd>{amountText(totals.tokens,decimals)} {symbol}</dd></div>}
          {totals.ckb>0n&&<div><dt>{t('CKB set aside to buy','用于买入的 CKB')}</dt><dd>{ckbText(totals.ckb)} CKB</dd></div>}
          <div><dt>{t('Refundable deposit','可退还押金')}</dt><dd>{ckbText(deposit)} CKB</dd></div></dl>
        {complete&&(shortTokens||shortCkb)&&<p className="b-banner" data-tone="warn" role="alert">{shortTokens?t(`Your wallet does not hold that much ${symbol}.`,`钱包中的 ${symbol} 不足。`)
          :t(`You need enough CKB for these orders, the ${ckbText(deposit)} CKB deposit and ${ckbText(changeFloor)} CKB left in your wallet.`,`你需要足够的 CKB 支付这些订单、${ckbText(deposit)} CKB 押金，并在钱包中保留 ${ckbText(changeFloor)} CKB。`)}</p>}
        <div className="xc-form-actions">
          {editing&&<button type="button" className="b-btn" onClick={()=>{setEditing(undefined);setRows([blank(0)]);}}>{t('Cancel edit','取消编辑')}</button>}
          <button className="b-btn b-btn--brand" disabled={!!action.busy||exchange.pending||!complete||shortTokens||shortCkb}>{action.busy==='publish'?t('Preparing…','正在准备…'):t('Continue','继续')}</button></div>
      </form>
    </section>
    <section className="portfolio-surface" aria-labelledby="xc-open-title">
      <h2 id="xc-open-title">{t('Your open orders','你的挂单')}</h2>
      {open.length?<OrderList rows={open} exchange={exchange} action={action} onEdit={edit}/>
        :<p className="xc-hint">{exchange.active?.state==='submitted'?t('This list updates when your transaction confirms.','交易确认后，此列表将更新。'):t('You have no open orders.','你没有挂单。')}</p>}
    </section>
  </div>;
}
