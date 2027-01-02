"use client";

import {useState} from 'react';
import {copy} from '../copy';
import {CopyIcon} from '../../design/icons';
import type {ExchangeMarket} from '../../../lib/v2-engine/exchange-catalog';
import {api,brief,ckbText,parsePoint,pointText,usePolled,useText,type Point,type Status} from './client';
import {useExchange,type ExchangeConfig} from './use-exchange';
import {ActionSheet,TransactionStatus,costRows,useAction} from './Status';

type Community={registered:boolean;volume:string;activeTraders:number;claimableFees:string;refundableCapacity:string;shards:{outPoint:Point;fees:string}[];
  markets:{id:string;gross:string;curated:boolean}[];leaderboard:{trader:string;gross:string}[]};
const day=86_400_000;

export default function CommunityScreen({catalog,...config}:ExchangeConfig&{catalog:ExchangeMarket[]}){
  const exchange=useExchange(config),{wallet,account}=exchange,{t,locale}=useText(),action=useAction(exchange);
  const [days,setDays]=useState(30),[picked,setPicked]=useState<string[]>([]),[collectors,setCollectors]=useState(2),[pasted,setPasted]=useState(''),[copied,setCopied]=useState(false);
  const owner=wallet?.owner.hash(),house=owner===config.manifest.feePolicy.platform;
  const community=usePolled(owner?async signal=>{
    const rows=await api<Status[]>({action:'activity',owner},signal);
    const created=rows.find(row=>row.state==='confirmed'&&row.detail?.action==='register');
    let registration:Point|undefined=created&&{txHash:created.txHash,index:'0x0'};
    if(!registration&&pasted)registration=parsePoint(pasted);
    const stats=await api<Community>({action:'community',beneficiary:owner,registration,from:Date.now()-days*day,to:Date.now()+day},signal);
    return {stats,registration};
  }:undefined,(owner??'')+days+pasted,30_000,exchange.version);
  const stats=community.data?.stats,registration=community.data?.registration,rewards=stats?BigInt(stats.claimableFees):0n;
  const link=registration&&stats?.registered&&typeof window!=='undefined'?new URL('/?ref='+encodeURIComponent(pointText(registration)),window.location.origin).href:'';
  const register=()=>action.start('register',async()=>{
    const review=await exchange.prepare({action:'operation',operation:{action:'register',shards:collectors,curated:picked}});
    return {title:t('Create your community','创建社区'),review,confirm:t('Create community','创建社区'),done:t('Community created.','社区已创建。'),rows:[
      [t('Refundable deposit','可退还押金'),ckbText(review.deposited??review.accounting?.occupied??'0')+' CKB',true],...costRows(review,exchange,t)],
      note:t('Rewards are paid to this wallet. The deposit comes back when you collect and close.','奖励将支付到此钱包。领取并关闭时押金会一并退回。')};
  });
  const collect=()=>action.start('claim',async()=>{
    const review=await exchange.prepare({action:'operation',operation:{action:'claim',shards:[]}}),fees=BigInt(review.collectorClaims??rewards);
    return {title:t('Collect rewards','领取奖励'),review,confirm:t('Collect','领取'),done:t('Rewards collected.','奖励已领取。'),rows:[
      [t('Rewards','奖励'),ckbText(fees)+' CKB',true],[t('Deposit returned','退回押金'),ckbText(BigInt(review.released??0)-fees)+' CKB'],...costRows(review,exchange,t)],
      note:t('This closes your community. Its link stops earning rewards.','这会关闭你的社区，其链接将不再产生奖励。')};
  });
  return <div className="launch-page">
    <header className="launch-head"><h1>{t('Community','社区')}</h1>
      <p>{t('Share a link. When people trade through it, your community earns part of the trade fee. They pay nothing extra.','分享你的链接。他人通过链接交易时，你的社区可获得部分手续费，交易者无需额外付费。')}</p></header>
    <div className="xc-stack"><TransactionStatus exchange={exchange}/></div>
    {!wallet?<section className="portfolio-surface xc-loading"><p>{t('Connect a wallet to create a community or see your rewards.','连接钱包以创建社区或查看奖励。')}</p>
      <button type="button" className="portfolio-primary" onClick={account.connect}>{copy(locale,'connect')}</button></section>:<>
      <div className="xc-section-head"><h2>{t('Your community','你的社区')}</h2><label>{t('Period','时间范围')} <select className="xc-input" value={days} onChange={event=>setDays(Number(event.target.value))}>
        {[7,30,90].map(value=><option key={value} value={value}>{t(`Last ${value} days`,`最近 ${value} 天`)}</option>)}</select></label></div>
      <dl className="xc-tiles">
        <div><dt>{t('Rewards to collect','待领取奖励')}</dt><dd>{stats?ckbText(rewards):'—'} <small>CKB</small></dd></div>
        <div><dt>{t('Volume from your link','链接带来的成交额')}</dt><dd>{stats?ckbText(stats.volume,2):'—'} <small>CKB</small></dd></div>
        <div><dt>{t('Active traders','活跃交易者')}</dt><dd>{stats?.activeTraders??'—'}</dd></div>
      </dl>
      {community.error&&<p className="b-banner" data-tone="warn" role="alert">{t('Community data could not be refreshed.','无法刷新社区数据。')} <button type="button" className="b-btn b-btn--sm" onClick={community.refresh}>{copy(locale,'retry')}</button></p>}
      <div className="launch-grid">
        <section className="portfolio-surface">
          {house?<><h2>{t('Create your community','创建社区')}</h2><p className="xc-hint">{t('This wallet receives Brant’s own trade fees, so it cannot run a community too. Connect a different wallet.','此钱包用于收取 Brant 平台手续费，不能同时运营社区。请连接其他钱包。')}</p></>
          :link?<><h2>{t('Your link','你的链接')}</h2><p className="xc-link"><code>{link}</code>
            <button type="button" className="b-btn" onClick={()=>void navigator.clipboard.writeText(link).then(()=>{setCopied(true);setTimeout(()=>setCopied(false),2000);})}><CopyIcon/>{copied?t('Copied','已复制'):t('Copy','复制')}</button></p></>
          :<><h2>{t('Create your community','创建社区')}</h2>
            <form className="xc-form" onSubmit={event=>{event.preventDefault();void register();}}>
              {catalog.length>0&&<fieldset className="xc-checks"><legend>{t('Markets to feature (optional)','推荐市场（选填）')}</legend>{catalog.map(market=><label key={market.id} className="xc-check">
                <input type="checkbox" checked={picked.includes(market.id)} onChange={event=>setPicked(event.target.checked?[...picked,market.id]:picked.filter(id=>id!==market.id))}/>{market.symbol} · {market.name}</label>)}</fieldset>}
              <label>{t('Expected activity','预计活跃度')}<select className="xc-input" value={collectors} onChange={event=>setCollectors(Number(event.target.value))}>
                <option value={1}>{t('Small group','小型社群')}</option><option value={2}>{t('Active group','活跃社群')}</option><option value={4}>{t('Large community','大型社区')}</option></select>
                <span className="xc-hint">{t('A larger setting lets more people trade at the same moment and needs a larger refundable deposit.','较大的设置可支持更多人同时交易，并需要更多可退还押金。')}</span></label>
              <button className="b-btn b-btn--brand" disabled={!!action.busy||exchange.pending}>{action.busy==='register'?t('Preparing…','正在准备…'):t('Continue','继续')}</button>
            </form>
            <details className="xc-more"><summary>{t('I already created one','我已创建过社区')}</summary><label>{t('Transaction that created it','创建社区的交易')}<input className="xc-input" value={pasted} placeholder="0x…" onChange={event=>setPasted(event.target.value.trim())}/></label></details></>}
          {!house&&stats&&(stats.shards.length>0||stats.registered)&&<div className="xc-collect"><p>{t('Collecting also closes your community and returns its deposit. Its link stops earning. Create a new community to keep earning.','领取时会关闭你的社区并退回押金，其链接将不再产生奖励。如需继续获得奖励，请创建新社区。')}</p>
            <button type="button" className={'b-btn'+(rewards>0n?' b-btn--brand':'')} disabled={!!action.busy||exchange.pending} onClick={()=>void collect()}>{action.busy==='claim'?t('Preparing…','正在准备…'):rewards>0n?t('Collect rewards','领取奖励'):t('Close and return deposit','关闭并退回押金')}</button></div>}
        </section>
        <aside className="launch-aside"><h2 className="launch-token-name">{t('Top traders','交易排行')}</h2>
          {stats?.leaderboard.length?<ol className="xc-board">{stats.leaderboard.slice(0,10).map(row=><li key={row.trader}><code>{brief(row.trader)}</code><span>{ckbText(row.gross,2)} CKB</span></li>)}</ol>
            :<p className="xc-hint">{t('Traders appear here after their first confirmed trade through your link.','通过你的链接完成首笔交易后，交易者会显示在这里。')}</p>}
          {!!stats?.markets.length&&<><h3>{t('Markets','市场')}</h3><ol className="xc-board">{stats.markets.map(row=><li key={row.id}><a href={'/market/'+row.id}>{catalog.find(market=>market.id===row.id)?.symbol??brief(row.id)}</a><span>{ckbText(row.gross,2)} CKB</span></li>)}</ol></>}
        </aside>
      </div></>}
    <ActionSheet action={action} exchange={exchange}/>
  </div>;
}
