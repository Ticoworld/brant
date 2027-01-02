"use client";

import Link from 'next/link';
import {useState,type ReactNode} from 'react';
import {TokenMark} from '../TradePreview';
import {copy} from '../copy';
import {formatTokenAmount,parseTokenAmount,tokenScale} from '../../../lib/v2-engine/denomination';
import {amountText,ckbText,useHoldings,useText,type Holdings,type Position} from './client';
import {useExchange,type Exchange,type ExchangeConfig} from './use-exchange';
import {ActionSheet,TransactionStatus,networkRow,useAction,type Action} from './Status';
import OrdersPanel from './OrdersPanel';
import RecoveryPanel from './RecoveryPanel';

type Asset=Holdings['assets'][number];

export default function ExchangePortfolio({manage,asset,earlier,...config}:ExchangeConfig&{manage?:string;asset?:string;earlier?:ReactNode}){
  const exchange=useExchange(config),{account,wallet}=exchange,{t,locale}=useText();
  const holdings=useHoldings(wallet?.owner,exchange.version),action=useAction(exchange);
  const tab=manage==='maker'||manage==='recovery'?manage:'assets';
  const opening=account.state==='checking'||account.state==='connecting'||account.state==='ready'&&!wallet&&!exchange.walletError;
  return <div className="portfolio-overview">
    <header className="portfolio-heading">
      <h1>{copy(locale,'portfolio')}</h1>
      {wallet?<p title={account.address}>{t('Connected wallet','已连接钱包')} · <span>{account.address.slice(0,12)}…{account.address.slice(-8)}</span></p>
        :<p className="portfolio-lede">{t('Your CKB, tokens and open orders in one place.','在一处查看你的 CKB、代币和挂单。')}</p>}
    </header>
    <nav className="b-tabs xc-tabs" aria-label={t('Portfolio sections','资产分区')}>
      <Link href="/portfolio" aria-current={tab==='assets'?'page':undefined}>{t('Assets','资产')}</Link>
      <Link href="/portfolio?manage=maker" aria-current={tab==='maker'?'page':undefined}>{t('Orders and vaults','订单与金库')}</Link>
      <Link href="/portfolio?manage=recovery" aria-current={tab==='recovery'?'page':undefined}>{t('Recovery','恢复')}</Link>
    </nav>
    <div className="xc-stack"><TransactionStatus exchange={exchange}/></div>
    {!wallet&&tab!=='recovery'?<section className="portfolio-surface portfolio-connect">
      <div className="portfolio-connect-copy"><h2>{copy(locale,'connect')}</h2>
        <p>{t('Connect a Pudge wallet to see your CKB, tokens and orders.','连接 Pudge 钱包，查看你的 CKB、代币和订单。')}</p>
        <button type="button" className="portfolio-primary" disabled={opening} onClick={account.connect}>{copy(locale,opening?'walletChecking':'connect')}</button></div>
      <ul className="portfolio-ghost" aria-hidden="true">{[t('Spendable CKB','可用 CKB'),t('Tokens','代币'),t('Open orders','挂单')].map(label=><li key={label}><span>{label}</span><i/></li>)}</ul>
    </section>:tab==='assets'?<>
      <Assets holdings={holdings.data} error={holdings.error} retry={holdings.refresh} exchange={exchange} action={action}/>
      {earlier}
    </>:tab==='maker'?<OrdersPanel exchange={exchange} holdings={holdings.data} error={holdings.error} retry={holdings.refresh} action={action} asset={asset}/>
      :<RecoveryPanel exchange={exchange} holdings={holdings.data} error={holdings.error} retry={holdings.refresh} action={action}/>}
    <ActionSheet action={action} exchange={exchange}/>
  </div>;
}

function Assets({holdings,error,retry,exchange,action}:{holdings?:Holdings;error:string;retry:()=>void;exchange:Exchange;action:Action}){
  const {t,locale}=useText();
  if(!holdings)return <section className="portfolio-surface xc-loading" role="status">{error?<>{t('Your balances could not be read.','无法读取你的余额。')} <button type="button" className="b-btn b-btn--sm" onClick={retry}>{copy(locale,'retry')}</button></>
    :t('Reading your balances from CKB…','正在从 CKB 读取余额…')}</section>;
  const owned=holdings.assets.filter(row=>BigInt(row.tokens)+BigInt(row.custody)>0n);
  const inOrders=holdings.assets.flatMap(row=>row.positions).reduce((sum,row)=>sum+BigInt(row.capacity),0n);
  const withTokens=holdings.assets.reduce((sum,row)=>sum+BigInt(row.tokenCapacity),0n);
  const value=(row:Asset)=>row.price===undefined?undefined:(BigInt(row.tokens)+BigInt(row.custody))*BigInt(row.price)/tokenScale(row.market.decimals);
  const total=owned.reduce((sum,row)=>sum+(value(row)??0n),BigInt(holdings.capacity)+inOrders+withTokens);
  return <>
    {exchange.active?.state==='submitted'&&<p className="xc-hint" role="status">{t('Funds from your last transaction return when it confirms.','上一笔交易中的资金将在确认后返回。')}</p>}
    <dl className="xc-tiles">
      <div><dt>{t('Estimated total','预估总额')}</dt><dd>{ckbText(total,2)} <small>CKB</small><small className="xc-note">{t('Without RVK and JQT','不含 RVK 与 JQT')}</small></dd></div>
      <div><dt>{t('Spendable CKB','可用 CKB')}</dt><dd>{ckbText(holdings.capacity,2)} <small>CKB</small>{withTokens>0n&&<small className="xc-note">{t(`${ckbText(withTokens,2)} CKB holds your tokens`,`${ckbText(withTokens,2)} CKB 用于存放代币`)}</small>}</dd></div>
      <div><dt>{t('CKB in your orders','订单中的 CKB')}</dt><dd>{ckbText(inOrders,2)} <small>CKB</small></dd></div>
    </dl>
    <section className="portfolio-surface" aria-labelledby="xc-assets">
      <h2 id="xc-assets">{t('Tokens','代币')}</h2>
      {owned.length?<ul className="xc-assets">{owned.map(row=><AssetRow key={row.market.id} row={row} value={value(row)} exchange={exchange} action={action}/>)}</ul>
        :<p className="xc-hint">{t('No tokens yet.','暂无代币。')} <Link href="/">{t('Browse markets','浏览市场')}</Link></p>}
      {error&&<p className="xc-hint" role="status">{t('Showing your last checked balances.','正在显示上次核对的余额。')} <button type="button" className="b-btn b-btn--sm" onClick={retry}>{copy(locale,'retry')}</button></p>}
    </section>
  </>;
}

function AssetRow({row,value,exchange,action}:{row:Asset;value?:bigint;exchange:Exchange;action:Action}){
  const {t}=useText(),{market}=row,{symbol,decimals}=market,custody=BigInt(row.custody);
  const [open,setOpen]=useState(false),[input,setInput]=useState('');
  const move=()=>action.start('withdraw',async()=>{
    const quantity=parseTokenAmount(input,decimals);
    if(!quantity||quantity>custody)throw Error(t('Enter an amount up to your Brant balance.','请输入不超过 Brant 内余额的数量。'));
    const review=await exchange.prepare({action:'operation',operation:{action:'withdraw',initialization:market.source.txHash,collectorFees:market.collectorFees,quantity:quantity.toString()}});
    const held=review.accounting?BigInt(review.accounting.occupied)-BigInt(review.accounting.occupiedBefore):0n;
    return {title:t(`Move ${symbol} to your wallet`,`将 ${symbol} 转入钱包`),review,confirm:t('Move to wallet','转入钱包'),rows:[
      [t('You receive','你将收到'),amountText(quantity,decimals,8)+' '+symbol,true],
      ...(held>0n?[[t('CKB held with the tokens','随代币存放的 CKB'),ckbText(held,2)+' CKB'] as [string,string]]:[]),networkRow(review,t)],
      note:held>0n?t('CKB stores tokens in your wallet alongside a small amount of CKB. It stays yours and is freed when the tokens leave. Some wallets do not list every CKB token, so check your balance here.','CKB 会将代币与少量 CKB 一同存放在你的钱包中。这部分 CKB 仍归你所有，代币转出后即可使用。部分钱包不会列出所有 CKB 代币，请在此查看余额。'):undefined};
  });
  return <li>
    <div className="xc-asset">
      <div className="xc-asset-name"><TokenMark symbol={symbol}/><div><h3>{symbol}</h3><p>{market.name}</p></div></div>
      <dl><div><dt>{t('In Brant','Brant 内')}</dt><dd>{amountText(custody,decimals,4)}</dd></div>
        <div><dt>{t('In wallet','钱包内')}</dt><dd>{amountText(row.tokens,decimals,4)}</dd></div>
        <div><dt>{t('Value','估值')}</dt><dd>{value===undefined?'—':ckbText(value,2)+' CKB'}</dd></div></dl>
      <div className="xc-asset-actions"><Link className="b-btn b-btn--sm" href={'/market/'+market.id}>{t('Trade','交易')}</Link>
        {custody>0n&&<button type="button" className="b-btn b-btn--sm" aria-expanded={open} onClick={()=>setOpen(!open)}>{t('Move to wallet','转入钱包')}</button>}</div>
    </div>
    {open&&<form className="xc-inline" onSubmit={event=>{event.preventDefault();void move();}}>
      <label>{t('Amount','数量')}<input className="xc-input" inputMode="decimal" value={input} onChange={event=>setInput(event.target.value)}/></label>
      <button type="button" className="b-btn" onClick={()=>setInput(formatTokenAmount(custody,decimals))}>{t('Max','最大')}</button>
      <button className="b-btn b-btn--brand" disabled={!!action.busy||exchange.pending||!input}>{action.busy==='withdraw'?t('Preparing…','正在准备…'):t('Continue','继续')}</button>
    </form>}
  </li>;
}

export function positionSummary(row:Position,symbol:string,decimals:number,t:(en:string,cn:string)=>string){
  const scale=tokenScale(decimals);
  return row.levels.map(level=>{
    const total=BigInt(level.total),left=BigInt(level.remaining);
    return {side:level.side,label:(level.side==='ask'?t('Sell','卖出'):t('Buy','买入'))+` ${amountText(left,decimals,4)} ${symbol} @ ${ckbText(BigInt(level.quote)*scale/total,8)} CKB`,
      filled:Number((total-left)*1000n/total)/10};
  });
}
