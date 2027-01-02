"use client";

import Link from 'next/link';
import {useState,type ReactNode} from 'react';
import {TokenMark} from '../TradePreview';
import {copy} from '../copy';
import {formatTokenAmount,parseTokenAmount,tokenScale} from '../../../lib/v2-engine/denomination';
import {amountText,ckbText,useHoldings,useText,type Holdings} from './client';
import {useExchange,type Exchange,type ExchangeConfig} from './use-exchange';
import {ActionSheet,TransactionStatus,costRows,useAction,type Action} from './Status';
import OrdersPanel from './OrdersPanel';
import RecoveryPanel from './RecoveryPanel';
import {useIndependentCopy,useKeepOfflineCopy} from './offline';
import {originalMarket} from './same-token';
import type {ExchangeMarket} from '../../../lib/v2-engine/exchange-catalog';

type Asset=Holdings['assets'][number];

export default function ExchangePortfolio({manage,asset,earlier,catalog,...config}:ExchangeConfig&{catalog:ExchangeMarket[];manage?:string;asset?:string;earlier?:ReactNode}){
  const exchange=useExchange(config),{account,wallet}=exchange,{t,locale}=useText();
  const holdings=useHoldings(wallet?.owner,exchange.version),action=useAction(exchange);
  useKeepOfflineCopy();
  const independent=useIndependentCopy();
  const tab=manage==='maker'||manage==='recovery'?manage:'assets';
  const opening=account.state==='checking'||account.state==='connecting'||account.state==='ready'&&!wallet&&!exchange.walletError;
  return <div className="portfolio-overview">
    <header className="portfolio-heading">
      <h1>{independent?t('Recover your Brant assets','恢复你的 Brant 资产'):copy(locale,'portfolio')}</h1>
      {wallet?<p title={account.address}>{t('Connected wallet','已连接钱包')} · <span>{account.address.slice(0,12)}…{account.address.slice(-8)}</span></p>
        :<p className="portfolio-lede">{independent?t('Connect your wallet to find what it holds in Brant and bring it back.','连接钱包，查找并取回其存放在 Brant 中的资产。'):t('Your CKB, tokens and open orders in one place.','在一处查看你的 CKB、代币和挂单。')}</p>}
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
      :<RecoveryPanel exchange={exchange} catalog={catalog} action={action}/>}
    <ActionSheet action={action} exchange={exchange}/>
  </div>;
}

function Assets({holdings,error,retry,exchange,action}:{holdings?:Holdings;error:string;retry:()=>void;exchange:Exchange;action:Action}){
  const {t,locale}=useText();
  if(!holdings)return <section className="portfolio-surface xc-loading" role="status">{error?<>{t('Your balances could not be read.','无法读取你的余额。')} <button type="button" className="b-btn b-btn--sm" onClick={retry}>{copy(locale,'retry')}</button></>
    :t('Reading your balances from CKB…','正在从 CKB 读取余额…')}</section>;
  const ordered=(row:Asset)=>row.positions.reduce((sum,position)=>sum+BigInt(position.tokens),0n);
  // Tokens from Brant's first market have their own balance card below, so they appear here only with open orders.
  const owned=holdings.assets.filter(row=>originalMarket(row.market.id)?ordered(row)>0n:BigInt(row.tokens)+BigInt(row.custody)+ordered(row)>0n);
  const inOrders=holdings.assets.flatMap(row=>row.positions).reduce((sum,row)=>sum+BigInt(row.capacity),0n);
  const withTokens=holdings.assets.reduce((sum,row)=>sum+BigInt(row.tokenCapacity),0n);
  const value=(row:Asset)=>row.price===undefined?undefined:(BigInt(row.tokens)+BigInt(row.custody)+ordered(row))*BigInt(row.price)/tokenScale(row.market.decimals);
  const total=owned.reduce((sum,row)=>sum+(value(row)??0n),BigInt(holdings.capacity)+inOrders+withTokens);
  const unpriced=owned.filter(row=>row.price===undefined&&!originalMarket(row.market.id)).map(row=>row.market.symbol),left=[...unpriced,'RVK','JQT'];
  return <>
    {exchange.active?.state==='submitted'&&<p className="xc-hint" role="status">{t('Funds from your last transaction return when it confirms.','上一笔交易中的资金将在确认后返回。')}</p>}
    <dl className="xc-tiles">
      <div><dt>{t('Estimated total','预估总额')}</dt><dd>{ckbText(total,2)} <small>CKB</small><small className="xc-note">{t(`Without ${left.slice(0,-1).join(', ')} and ${left.at(-1)}`,`不含 ${left.join('、')}`)}</small></dd></div>
      <div><dt>{t('Spendable CKB','可用 CKB')}</dt><dd>{ckbText(holdings.capacity,2)} <small>CKB</small>{withTokens>0n&&<small className="xc-note">{t(`${ckbText(withTokens,2)} CKB holds your tokens`,`${ckbText(withTokens,2)} CKB 用于存放代币`)}</small>}</dd></div>
      <div><dt>{t('CKB in your orders','订单中的 CKB')}</dt><dd>{ckbText(inOrders,2)} <small>CKB</small></dd></div>
    </dl>
    <section className="portfolio-surface" aria-labelledby="xc-assets">
      <h2 id="xc-assets">{t('Tokens','代币')}</h2>
      {owned.length?<ul className="xc-assets">{owned.map(row=><AssetRow key={row.market.id} row={row} ordered={ordered(row)} value={value(row)} exchange={exchange} action={action}/>)}</ul>
        :<p className="xc-hint">{t('No tokens yet.','暂无代币。')} <Link href="/">{t('Browse markets','浏览市场')}</Link></p>}
      {error&&<p className="xc-hint" role="status">{t('Showing your last checked balances.','正在显示上次核对的余额。')} <button type="button" className="b-btn b-btn--sm" onClick={retry}>{copy(locale,'retry')}</button></p>}
    </section>
  </>;
}

function AssetRow({row,ordered,value,exchange,action}:{row:Asset;ordered:bigint;value?:bigint;exchange:Exchange;action:Action}){
  const {t}=useText(),{market}=row,{symbol,decimals}=market,custody=BigInt(row.custody);
  const [open,setOpen]=useState(false),[input,setInput]=useState('');
  const move=()=>action.start('withdraw',async()=>{
    const quantity=parseTokenAmount(input,decimals);
    if(!quantity||quantity>custody)throw Error(t('Enter an amount up to your Brant balance.','请输入不超过 Brant 内余额的数量。'));
    const review=await exchange.prepare({action:'operation',operation:{action:'withdraw',initialization:market.source.txHash,collectorFees:market.collectorFees,quantity:quantity.toString()}});
    const text=amountText(quantity,decimals,8)+' '+symbol;
    return {title:t(`Move ${symbol} to your wallet`,`将 ${symbol} 转入钱包`),review,confirm:t('Move to wallet','转入钱包'),done:t(`${text} moved to your wallet.`,`${text} 已转入钱包。`),rows:[
      [t('You receive','你将收到'),text,true],...costRows(review,exchange,t)],
      note:t('CKB stores tokens in your wallet alongside a small amount of CKB. It stays yours and is freed when the tokens leave. Some wallets do not list every CKB token, so check your balance here.','CKB 会将代币与少量 CKB 一同存放在你的钱包中。这部分 CKB 仍归你所有，代币转出后即可使用。部分钱包不会列出所有 CKB 代币，请在此查看余额。')};
  });
  return <li>
    <div className="xc-asset">
      <div className="xc-asset-name"><TokenMark symbol={symbol}/><div><h3>{symbol}</h3><p>{market.name}</p></div></div>
      <dl><div><dt>{t('In Brant','Brant 内')}</dt><dd>{amountText(custody,decimals,4)}</dd></div>
        <div><dt>{t('In wallet','钱包内')}</dt><dd>{amountText(row.tokens,decimals,4)}</dd></div>
        {ordered>0n&&<div><dt>{t('In orders','订单内')}</dt><dd>{amountText(ordered,decimals,4)}</dd></div>}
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
