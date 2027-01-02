"use client";

import {useState} from 'react';
import {copy} from '../copy';
import {formatTokenAmount,parseTokenAmount} from '../../../lib/v2-engine/denomination';
import {discoverCustody,discoverPositions,discoverRewards} from '../../../lib/v2-engine/exchange-positions';
import type {ExchangeBook} from '../../../lib/v2-engine/exchange-manifest';
import type {ExchangeMarket} from '../../../lib/v2-engine/exchange-catalog';
import {amountText,brief,ckbText,friendly,isVault,parsePoint,pointText,usePolled,useText,type Review} from './client';
import type {Exchange} from './use-exchange';
import {costRows,type Action,type Pending,type SummaryRow} from './Status';
import {independentCopy,useOfflineCopy} from './offline';

/** Finds, builds, signs and sends every recovery with the wallet and a CKB node. Nothing here calls Brant's server. */
export default function RecoveryPanel({exchange,catalog,action}:{exchange:Exchange;catalog:ExchangeMarket[];action:Action}){
  const {t,locale}=useText(),{wallet,account,manifest,chain,nodes,version}=exchange,offline=useOfflineCopy();
  const owner=wallet?.owner,hash=owner?.hash()??'',key=hash;
  const orders=usePolled(owner&&(()=>discoverPositions(chain.reader,manifest,hash,catalog.map(market=>market.type))),'orders'+key,60_000,version);
  const custody=usePolled(owner&&(()=>discoverCustody(chain.reader,manifest,hash)),'custody'+key,60_000,version);
  const rewards=usePolled(owner&&(()=>discoverRewards(chain.reader,manifest,owner)),'rewards'+key,60_000,version);
  const [token,setToken]=useState(''),[quantity,setQuantity]=useState('');
  const [reference,setReference]=useState(''),[book,setBook]=useState<ExchangeBook>('vaultFee'),[asset,setAsset]=useState('');
  const named=(id:string)=>{const market=catalog.find(row=>row.id===id);return {symbol:market?.symbol??brief(id),decimals:market?.decimals??0,unnamed:!market};};
  const chosen=custody.data?.find(row=>row.asset===token)??custody.data?.[0],held=chosen&&named(chosen.asset);
  const blocked=!!action.busy||exchange.pending;
  const show=(title:string,review:Review,rows:SummaryRow[],done:string):Pending=>({title,review,rows:[...rows,...costRows(review,exchange,t)],confirm:t('Approve recovery','批准恢复'),done,direct:true,
    note:t('This goes from your wallet straight to CKB. Brant’s server is not involved.','交易将从你的钱包直接发送到 CKB，不经过 Brant 服务器。')});
  const exit=(name:string,operation:{book:ExchangeBook;type:unknown;root:unknown},tokens?:string)=>action.start(name,async()=>{
    const review=await exchange.prepareDirect({action:'exit',...operation});
    return show(t('Recover this order','恢复此订单'),review,[[t('CKB returned','退回 CKB'),ckbText(review.released??'0',8)+' CKB',true],
      ...(tokens===''?[]:[[t('Tokens returned','退回代币'),tokens??t('All tokens left in the order','订单中剩余的全部代币'),true] as SummaryRow])],t('Order recovered.','订单已恢复。'));});
  const waiting=(read:{data?:unknown;error:string;refresh:()=>void},reading:string)=>read.error?<p className="b-banner" data-tone="warn" role="alert">{t('CKB could not be read, so this list may be incomplete. Nothing has moved.','无法读取 CKB，此列表可能不完整。你的资产没有变动。')} <button type="button" className="b-btn b-btn--sm" onClick={read.refresh}>{copy(locale,'retry')}</button></p>
    :!read.data&&<p className="xc-hint" role="status">{reading}</p>;
  const reward=rewards.data&&rewards.data.fees+rewards.data.deposit>0n?rewards.data:undefined;
  const independent=offline==='copy';
  return <div className="portfolio-layout xc-recovery"><section className="portfolio-surface" aria-labelledby="xc-recovery-title">
    <h2 id="xc-recovery-title">{t('What you can recover','可恢复的资产')}</h2>
    {!wallet?<button type="button" className="portfolio-primary" onClick={account.connect}>{copy(locale,'connect')}</button>:<>
      <h3>{t('Your orders and vaults','你的订单与金库')}</h3>
      {waiting(orders,t('Looking for your orders on CKB…','正在 CKB 上查找你的订单…'))}
      {orders.data&&(orders.data.length?<ul className="xc-positions">{orders.data.map(row=>{
        const {symbol,decimals,unnamed}=named(row.asset),name=pointText(row.root),tokens=row.tokens>0n?amountText(row.tokens,decimals,8)+' '+(unnamed?t('units of ','单位 '):'')+symbol:'';
        return <li key={name}><h3>{symbol} {isVault(row.book)?t('vault','金库'):t('order','订单')}{row.levels.every(level=>level.remaining===0n)&&' · '+t('filled','已成交')}</h3>
          <p className="xc-hint">{t('Holding','存有')} {ckbText(row.capacity)} CKB{tokens&&' · '+tokens}</p>
          {row.type?<button type="button" className="b-btn b-btn--sm" disabled={blocked} onClick={()=>void exit(name,{book:row.book,type:row.type,root:row.root},tokens)}>{action.busy===name?t('Reading CKB…','正在读取 CKB…'):t('Recover','恢复')}</button>
            :<p className="xc-hint">{t('This token is not in the list saved with this page. Open Brant once it is back to recover this order.','此代币不在本页面保存的列表中。请在 Brant 恢复后打开以取回此订单。')}</p>}</li>;})}</ul>
        :<p className="xc-hint">{t('No open orders found for this wallet.','此钱包没有挂单。')}</p>)}
      <h3>{t('Tokens held in Brant','存放在 Brant 内的代币')}</h3>
      {waiting(custody,t('Looking for your tokens on CKB…','正在 CKB 上查找你的代币…'))}
      {custody.data&&(chosen&&held?<form className="xc-form" onSubmit={event=>{event.preventDefault();void action.start('custody',async()=>{
          const amount=parseTokenAmount(quantity,held.decimals);
          if(!amount||amount>chosen.balance)throw Error(t('Enter an amount up to your Brant balance.','请输入不超过 Brant 内余额的数量。'));
          const review=await exchange.prepareDirect({action:'withdraw',initialization:chosen.initialization,collectorFees:chosen.collectorFees,quantity:amount.toString()});
          const text=amountText(amount,held.decimals,8)+' '+held.symbol;
          return show(t('Recover tokens','恢复代币'),review,[[t('You receive','你将收到'),text,true]],t(`${text} recovered.`,`已恢复 ${text}。`));
        });}}>
        {custody.data.length>1&&<label>{t('Token','代币')}<select className="xc-input" value={chosen.asset} onChange={event=>{setToken(event.target.value);setQuantity('');}}>{custody.data.map(row=><option key={row.asset} value={row.asset}>{named(row.asset).symbol}</option>)}</select></label>}
        <label>{t('Amount','数量')} ({held.symbol})<input className="xc-input" required inputMode="decimal" value={quantity} onChange={event=>setQuantity(event.target.value)}/>
          {held.unnamed&&<span className="xc-hint">{t('This page does not have the name of this token yet, so the amount counts its smallest units. Recovery works the same way.','本页面尚无此代币的名称，因此数量以最小单位显示。恢复方式不变。')}</span>}
          <span className="xc-hint">{t('Available','可用')} {amountText(chosen.balance,held.decimals,8)} {held.symbol} <button type="button" className="b-btn b-btn--sm" onClick={()=>setQuantity(formatTokenAmount(chosen.balance,held.decimals))}>{t('Max','最大')}</button></span></label>
        <div className="xc-form-actions"><button className="b-btn b-btn--brand" disabled={blocked||!quantity}>{action.busy==='custody'?t('Reading CKB…','正在读取 CKB…'):t('Recover to wallet','恢复到钱包')}</button></div>
      </form>:<p className="xc-hint">{t('This wallet has no tokens held in Brant.','此钱包没有存放在 Brant 内的代币。')}</p>)}
      <h3>{t('Community rewards','社区奖励')}</h3>
      {waiting(rewards,t('Looking for rewards on CKB…','正在 CKB 上查找奖励…'))}
      {rewards.data&&(reward?<><p className="xc-hint">{ckbText(reward.fees,8)} CKB {t('in rewards and','奖励，以及')} {ckbText(reward.deposit)} CKB {t('deposit. Recovering them closes your community.','押金。恢复后社区将关闭。')}</p>
        <button type="button" className="b-btn b-btn--sm" disabled={blocked} onClick={()=>void action.start('claim',async()=>{const review=await exchange.prepareDirect({action:'claim',shards:[]});
          return show(t('Recover community rewards','恢复社区奖励'),review,[[t('Returned to your wallet','退回钱包'),ckbText(review.released??'0',8)+' CKB',true]],t('Community rewards recovered.','社区奖励已恢复。'));})}>{action.busy==='claim'?t('Reading CKB…','正在读取 CKB…'):t('Recover','恢复')}</button></>
        :<p className="xc-hint">{t('This wallet has no community rewards or deposit.','此钱包没有社区奖励或押金。')}</p>)}
    </>}
  </section>
  <section className="portfolio-surface" aria-labelledby="xc-recovery-about">
    <h2 id="xc-recovery-about">{t('How this works','工作方式')}</h2>
    <p>{t('This page finds your assets on CKB and returns them to your wallet. You approve each one, and Brant’s server is never involved.','本页面直接在 CKB 上查找你的资产并退回钱包。每笔都由你批准，全程不经过 Brant 服务器。')}{!independent&&' '+t('For everyday use, Assets and Orders are quicker.','日常操作请使用“资产”和“订单”。')}</p>
    <p className="b-banner" data-tone={offline==='ready'||independent?'ok':'info'}>{independent?t('This is the independent copy. It does not use Brant’s site at all.','这是独立副本，完全不使用 Brant 网站。')
      :offline==='ready'?t('This page is saved in this browser and opens even when Brant is offline.','本页面已保存在此浏览器中，Brant 离线时也能打开。')
      :offline==='saving'?t('Saving this page in your browser, so it opens even when Brant is offline…','正在将本页面保存到浏览器，以便 Brant 离线时也能打开…')
      :t('This browser cannot save the page for offline use. Recovery still works while the page is open.','此浏览器无法离线保存本页面。页面打开时仍可进行恢复。')}</p>
    {!independent&&<p className="xc-hint">{t('On another device, or after clearing your browser, use the independent copy. Keep this address:','更换设备或清除浏览器数据后，请使用独立副本。请保存此地址：')} <a href={independentCopy} target="_blank" rel="noreferrer">{independentCopy.replace('https://','')}</a></p>}
    {wallet&&<details className="xc-more"><summary>{t('Recover an order that is not listed','恢复未列出的订单')}</summary>
        <form className="xc-form" onSubmit={event=>{event.preventDefault();let root;try{root=parsePoint(reference);}catch(error){action.setError(friendly(error,t));return;}
          const item=catalog.find(row=>row.id===asset)??catalog[0];if(item)void exit('manual',{book,type:item.type,root});}}>
          <label>{t('Transaction that created it','创建该订单的交易')}<input className="xc-input" required value={reference} onChange={event=>setReference(event.target.value)} placeholder="0x…"/></label>
          <label>{t('Token','代币')}<select className="xc-input" value={asset||catalog[0]?.id} onChange={event=>setAsset(event.target.value)}>{catalog.map(row=><option key={row.id} value={row.id}>{row.symbol}</option>)}</select></label>
          <label>{t('Order type','订单类型')}<select className="xc-input" value={book} onChange={event=>setBook(event.target.value as ExchangeBook)}>
            <option value="vaultFee">{t('Vault','金库')}</option><option value="standaloneFee">{t('Single order','单个订单')}</option>
            <option value="vault">{t('Vault without trade fee','无手续费金库')}</option><option value="standalone">{t('Single order without trade fee','无手续费单个订单')}</option></select></label>
          <button className="b-btn b-btn--brand" disabled={blocked||!catalog.length}>{t('Continue','继续')}</button>
        </form></details>}
    <p className="xc-hint">{t('CKB nodes used by this page','本页面使用的 CKB 节点')}: {nodes.map((url,index)=><span key={url}>{index>0&&', '}<code>{new URL(url).host}</code></span>)}</p>
  </section></div>;
}
