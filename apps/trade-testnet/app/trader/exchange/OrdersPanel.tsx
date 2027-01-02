"use client";

import {useEffect,useState} from 'react';
import {copy} from '../copy';
import {formatTokenAmount,parseTokenAmount,tokenScale} from '../../../lib/v2-engine/denomination';
import type {ExchangeBook} from '../../../lib/v2-engine/exchange-manifest';
import {amountText,ckbText,isVault,pointText,useText,type Holdings,type Point,type Position} from './client';
import type {Exchange} from './use-exchange';
import {networkRow,type Action,type SummaryRow} from './Status';
import {positionSummary} from './ExchangePortfolio';

type Row={id:number;side:'ask'|'bid';price:string;amount:string};
const blank=(id:number):Row=>({id,side:'ask',price:'',amount:''});

export default function OrdersPanel({exchange,holdings,error,retry,action,asset}:{exchange:Exchange;holdings?:Holdings;error:string;retry:()=>void;action:Action;asset?:string}){
  const {t,locale}=useText(),assets=holdings?.assets??[];
  const [chosen,setChosen]=useState(asset??'');
  const current=assets.find(row=>row.market.id===chosen)??assets[0],market=current?.market;
  const [rows,setRows]=useState<Row[]>([blank(0)]);
  const [kind,setKind]=useState<'vault'|'standalone'>('vault');
  const [fees,setFees]=useState(true);
  const [editing,setEditing]=useState<{root:Point;book:ExchangeBook}>();
  const active=exchange.active?.state==='confirmed'?exchange.active.id:'';
  useEffect(()=>{if(active){setRows([blank(0)]);setEditing(undefined);}},[active]);
  if(!holdings||!market)return <section className="portfolio-surface xc-loading" role="status">{error?<>{t('Your orders could not be read.','无法读取你的订单。')} <button type="button" className="b-btn b-btn--sm" onClick={retry}>{copy(locale,'retry')}</button></>
    :holdings?t('There are no listed tokens yet.','尚无已上架代币。'):t('Reading your orders from CKB…','正在从 CKB 读取订单…')}</section>;
  const {symbol,decimals}=market,scale=tokenScale(decimals);
  const book:ExchangeBook=editing?.book??(kind==='vault'?(fees?'vaultFee':'vault'):(fees?'standaloneFee':'standalone'));
  const update=(id:number,change:Partial<Row>)=>setRows(rows.map(row=>row.id===id?{...row,...change}:row));
  const totals=rows.reduce((sum,row)=>{
    try{const quantity=parseTokenAmount(row.amount,decimals);
      if(row.side==='ask')sum.tokens+=quantity;else sum.ckb+=quantity*parseTokenAmount(row.price,8)/scale;}catch{}
    return sum;
  },{tokens:0n,ckb:0n});

  const publish=()=>action.start('publish',async()=>{
    const levels=rows.map(row=>{
      const quantity=parseTokenAmount(row.amount,decimals),quote=quantity*parseTokenAmount(row.price,8)/scale;
      if(!quantity||!quote)throw Error(t('Enter a price and an amount for every order.','请为每个订单填写价格和数量。'));
      return {side:row.side,quantity:quantity.toString(),quote:quote.toString()};
    });
    const review=await exchange.prepare({action:'operation',operation:{action:'post',book,type:market.type,levels,root:editing?.root}});
    const list:SummaryRow[]=rows.map(row=>[row.side==='ask'?t('Sell','卖出'):t('Buy','买入'),`${row.amount} ${symbol} @ ${row.price} CKB`]);
    if(totals.tokens>0n)list.push([t('Tokens you put up for sale','你挂出的代币'),amountText(totals.tokens,decimals,8)+' '+symbol]);
    if(BigInt(review.deposited??0)>0n)list.push([t('CKB placed in the order','放入订单的 CKB'),ckbText(review.deposited!)+' CKB',true]);
    return {title:editing?t('Update your vault','更新金库'):t('Place your order','提交挂单'),review,confirm:editing?t('Update','更新'):t('Place order','提交挂单'),rows:[...list,networkRow(review,t)],
      note:t('The CKB in your order includes a deposit that keeps it on chain. Close the order at any time to get back everything that has not traded.','订单中的 CKB 包含用于链上存放的押金。你可随时关闭订单，取回所有未成交的资金。')};
  });
  const close=(row:Position,item:typeof market)=>action.start(pointText(row.root),async()=>{
    const review=await exchange.prepare({action:'operation',operation:{action:'exit',book:row.book,type:item.type,root:row.root}});
    return {title:t('Close and withdraw','关闭并取回'),review,confirm:t('Close order','关闭订单'),rows:[
      ...(BigInt(row.tokens)>0n?[[t('Tokens returned','退回代币'),amountText(row.tokens,item.decimals,8)+' '+item.symbol,true] as SummaryRow]:[]),
      [t('CKB returned','退回 CKB'),ckbText(row.capacity)+' CKB',true],networkRow(review,t)]};
  });
  const edit=(row:Position,item:typeof market)=>{
    const itemScale=tokenScale(item.decimals);
    setChosen(item.id);setEditing({root:row.root,book:row.book});
    setRows(row.levels.map((level,id)=>({id,side:level.side,amount:formatTokenAmount(BigInt(level.remaining),item.decimals),
      price:formatTokenAmount(BigInt(level.quote)*itemScale/BigInt(level.total),8)})));
    document.getElementById('xc-order-form')?.scrollIntoView({behavior:'smooth',block:'start'});
  };
  const open=assets.flatMap(entry=>entry.positions.map(position=>({entry,position})));
  return <div className="portfolio-layout">
    <section className="portfolio-surface" id="xc-order-form" aria-labelledby="xc-order-title">
      <h2 id="xc-order-title">{editing?t('Edit vault','编辑金库'):t('Place orders','挂单')}</h2>
      <p className="xc-hint">{t('Set your price and wait for a match. Put several prices in one vault to provide liquidity on both sides.','设定价格等待成交。可在同一金库中设置多个价位，双向提供流动性。')}</p>
      <form className="xc-form" onSubmit={event=>{event.preventDefault();void publish();}}>
        <label>{t('Token','代币')}<select className="xc-input" value={market.id} disabled={!!editing} onChange={event=>setChosen(event.target.value)}>
          {assets.map(row=><option key={row.market.id} value={row.market.id}>{row.market.symbol} · {row.market.name}</option>)}</select>
          <span className="xc-hint">{exchange.active?.state==='submitted'&&<>{t('Funds from your last transaction return when it confirms.','上一笔交易中的资金将在确认后返回。')}<br/></>}{t('In your wallet','钱包内')} {amountText(current.tokens,decimals,4)} {symbol} · {ckbText(holdings.capacity,2)} CKB
            {current.price!==undefined&&<> · {t('Market price','市场价')} {ckbText(current.price,8)} CKB</>}</span></label>
        {rows.map((row,index)=><fieldset key={row.id} className="xc-level"><legend>{t('Order','订单')} {index+1}</legend>
          <div className="preview-segment xc-side" data-side={row.side} role="group" aria-label={t('Side','方向')}>
            <button type="button" aria-pressed={row.side==='bid'} onClick={()=>update(row.id,{side:'bid'})}>{t('Buy','买入')}</button>
            <button type="button" aria-pressed={row.side==='ask'} onClick={()=>update(row.id,{side:'ask'})}>{t('Sell','卖出')}</button></div>
          <label>{t(`Price per ${symbol} (CKB)`,`每个 ${symbol} 的价格（CKB）`)}<input className="xc-input" required inputMode="decimal" value={row.price} onChange={event=>update(row.id,{price:event.target.value})}/></label>
          <label>{t('Amount','数量')} ({symbol})<input className="xc-input" required inputMode="decimal" value={row.amount} onChange={event=>update(row.id,{amount:event.target.value})}/></label>
          {rows.length>1&&<button type="button" className="b-btn b-btn--sm b-btn--quiet" onClick={()=>setRows(rows.filter(item=>item.id!==row.id))}>{t('Remove','移除')}</button>}
        </fieldset>)}
        {(kind==='vault'||editing)&&<button type="button" className="b-btn xc-add" onClick={()=>setRows([...rows,blank(Math.max(...rows.map(row=>row.id))+1)])}>{t('Add another price','添加价位')}</button>}
        {!editing&&<details className="xc-more"><summary>{t('Order options','订单选项')}</summary>
          <label className="xc-check"><input type="checkbox" checked={kind==='standalone'} onChange={event=>{setKind(event.target.checked?'standalone':'vault');setRows(rows.slice(0,1));}}/>{t('Post as a single order instead of a vault','作为单个订单发布，不使用金库')}</label>
          <label className="xc-check"><input type="checkbox" checked={fees} onChange={event=>setFees(event.target.checked)}/>{t('Traders pay the 0.30% trade fee, which also rewards communities','交易者支付 0.30% 手续费，其中一部分奖励社区')}</label>
        </details>}
        <div className="xc-form-actions">
          {editing&&<button type="button" className="b-btn" onClick={()=>{setEditing(undefined);setRows([blank(0)]);}}>{t('Cancel edit','取消编辑')}</button>}
          <button className="b-btn b-btn--brand" disabled={!!action.busy||exchange.pending}>{action.busy==='publish'?t('Preparing…','正在准备…'):t('Continue','继续')}</button></div>
      </form>
    </section>
    <section className="portfolio-surface" aria-labelledby="xc-open-title">
      <h2 id="xc-open-title">{t('Your open orders','你的挂单')}</h2>
      {open.length?<ul className="xc-positions">{open.map(({entry,position})=><li key={pointText(position.outPoint)}>
        <h3>{entry.market.symbol} {isVault(position.book)?t('vault','金库'):t('order','订单')}</h3>
        <ul>{positionSummary(position,entry.market.symbol,entry.market.decimals,t).map((level,index)=><li key={index} data-side={level.side}><span>{level.label}</span><small>{level.filled}% {t('filled','已成交')}</small></li>)}</ul>
        <p className="xc-hint">{t('Holding','存有')} {amountText(position.tokens,entry.market.decimals,4)} {entry.market.symbol} · {ckbText(position.capacity,2)} CKB</p>
        <div className="xc-asset-actions">{isVault(position.book)&&<button type="button" className="b-btn b-btn--sm" disabled={exchange.pending} onClick={()=>edit(position,entry.market)}>{t('Edit','编辑')}</button>}
          <button type="button" className="b-btn b-btn--sm" disabled={!!action.busy||exchange.pending} onClick={()=>void close(position,entry.market)}>{action.busy===pointText(position.root)?t('Preparing…','正在准备…'):t('Close and withdraw','关闭并取回')}</button></div>
      </li>)}</ul>:<p className="xc-hint">{exchange.active?.state==='submitted'?t('This list updates when your transaction confirms.','交易确认后，此列表将更新。'):t('You have no open orders.','你没有挂单。')}</p>}
    </section>
  </div>;
}
