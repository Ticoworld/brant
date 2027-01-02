"use client";

import {useState} from 'react';
import {copy} from '../copy';
import {formatTokenAmount,parseTokenAmount} from '../../../lib/v2-engine/denomination';
import {exchangeWithdrawalProofRequest,recoverExchangeLaunch} from '../../../lib/v2-engine/exchange-operations';
import {verifyExchangeManifest,type ExchangeBook} from '../../../lib/v2-engine/exchange-manifest';
import {amountText,ckbText,friendly,isVault,nativeRpc,parsePoint,pointText,useText,type Holdings,type Review} from './client';
import type {Exchange} from './use-exchange';
import {networkRow,type Action,type Pending,type SummaryRow} from './Status';

/** Every balance can be recovered with a wallet and any CKB node, even if this site is gone. */
export default function RecoveryPanel({exchange,holdings,error,retry,action}:{exchange:Exchange;holdings?:Holdings;error:string;retry:()=>void;action:Action}){
  const {t,locale}=useText(),{wallet,account,manifest}=exchange;
  const [proof,setProof]=useState<File>();
  const [token,setToken]=useState(''),[quantity,setQuantity]=useState('');
  const [reference,setReference]=useState(''),[book,setBook]=useState<ExchangeBook>('vaultFee'),[asset,setAsset]=useState('');
  const [message,setMessage]=useState('');
  const assets=holdings?.assets??[],launches=assets.filter(row=>BigInt(row.custody)>0n);
  const chosen=launches.find(row=>row.market.id===token)??launches[0];
  const positions=assets.flatMap(entry=>entry.positions.map(position=>({entry,position})));
  const show=(title:string,review:Review,rows:SummaryRow[]):Pending=>({title,review,rows:[...rows,networkRow(review,t)],confirm:t('Approve recovery','批准恢复'),direct:true,
    note:t('This goes from your wallet straight to CKB. Brant’s server is not involved.','交易将从你的钱包直接发送到 CKB，不经过 Brant 服务器。')});
  const exit=(name:string,operation:{book:ExchangeBook;type:unknown;root:unknown})=>action.start(name,async()=>
{const review=await exchange.prepareDirect({action:'exit',...operation});
    return show(t('Recover this order','恢复此订单'),review,[[t('CKB returned','退回 CKB'),ckbText(review.released??'0')+' CKB',true],[t('Tokens returned','退回代币'),t('All tokens left in the order','订单中剩余的全部代币')]]);});
  const withdrawal=()=>{
    if(!chosen)throw Error(t('You have no tokens held in Brant.','你没有存放在 Brant 内的代币。'));
    const amount=parseTokenAmount(quantity,chosen.market.decimals);
    if(!amount)throw Error(t('Enter an amount.','请输入数量。'));
    return {amount,operation:{initialization:chosen.market.source.txHash,collectorFees:chosen.market.collectorFees}};
  };
  const save=async()=>{
    setMessage('');
    try{
      const {amount,operation}=withdrawal(),rpc=nativeRpc(exchange.directRpc);
      await verifyExchangeManifest(rpc,manifest);
      const request=exchangeWithdrawalProofRequest(await recoverExchangeLaunch(rpc,manifest,operation),wallet!.owner.hash(),amount);
      const url=URL.createObjectURL(new Blob([JSON.stringify(request,null,2)],{type:'application/json'})),link=document.createElement('a');
      link.href=url;link.download='brant-withdrawal-request.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      setMessage(t('Request saved. Open it with the Brant proof tool, then choose the file it creates below.','请求已保存。用 Brant 证明工具打开它，再在下方选择生成的文件。'));
    }catch(error){setMessage(friendly(error,t));}
  };
  return <section className="portfolio-surface xc-recovery" aria-labelledby="xc-recovery-title">
    <h2 id="xc-recovery-title">{t('Recover without Brant','不依赖 Brant 恢复资产')}</h2>
    <p>{t('For everyday use, close orders under Orders and vaults and move tokens to your wallet under Assets. Use this page only if Brant’s server is unavailable.','日常使用请在“订单与金库”中关闭订单，在“资产”中将代币转入钱包。仅当 Brant 服务器不可用时才需使用本页。')}</p>
    <p className="b-banner" data-tone="info">{/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])/.test(exchange.directRpc)?t('You need a CKB Pudge node running on this computer at ','需要在本机运行 CKB Pudge 节点，地址为 '):t('This page reads and sends through the CKB node at ','本页面通过以下 CKB 节点读取和发送：')}<code>{exchange.directRpc}</code></p>
    {!wallet?<button type="button" className="portfolio-primary" onClick={account.connect}>{copy(locale,'connect')}</button>:<>
      {!holdings&&(error?<p className="b-banner" data-tone="warn" role="alert">{t('Brant could not load your orders and tokens, so they are not listed here. They are still on CKB.','Brant 无法加载你的订单和代币，因此未在此列出。它们仍在 CKB 上。')} <button type="button" className="b-btn b-btn--sm" onClick={retry}>{copy(locale,'retry')}</button></p>
        :<p className="xc-hint" role="status">{t('Reading your orders and tokens from CKB…','正在从 CKB 读取订单和代币…')}</p>)}
      <h3>{t('Your orders and vaults','你的订单与金库')}</h3>
      {positions.length?<ul className="xc-positions">{positions.map(({entry,position})=><li key={pointText(position.outPoint)}>
        <h3>{entry.market.symbol} {isVault(position.book)?t('vault','金库'):t('order','订单')}</h3>
        <button type="button" className="b-btn b-btn--sm" disabled={!!action.busy||exchange.pending} onClick={()=>void exit(pointText(position.root),{book:position.book,type:entry.market.type,root:position.root})}>
          {action.busy===pointText(position.root)?t('Reading CKB…','正在读取 CKB…'):t('Recover directly through CKB','直接通过 CKB 恢复')}</button></li>)}</ul>
        :holdings&&<p className="xc-hint">{t('No open orders found for this wallet.','此钱包没有挂单。')}</p>}
      <details className="xc-more"><summary>{t('Recover an order that is not listed','恢复未列出的订单')}</summary>
        <form className="xc-form" onSubmit={event=>{event.preventDefault();let root;try{root=parsePoint(reference);}catch(error){action.setError(friendly(error,t));return;}
          const item=assets.find(row=>row.market.id===asset)??assets[0];if(item)void exit('manual',{book,type:item.market.type,root});}}>
          <label>{t('Transaction that created it','创建该订单的交易')}<input className="xc-input" required value={reference} onChange={event=>setReference(event.target.value)} placeholder="0x…"/></label>
          <label>{t('Token','代币')}<select className="xc-input" value={asset} onChange={event=>setAsset(event.target.value)}>{assets.map(row=><option key={row.market.id} value={row.market.id}>{row.market.symbol}</option>)}</select></label>
          <label>{t('Order type','订单类型')}<select className="xc-input" value={book} onChange={event=>setBook(event.target.value as ExchangeBook)}>
            <option value="vaultFee">{t('Vault','金库')}</option><option value="standaloneFee">{t('Single order','单个订单')}</option>
            <option value="vault">{t('Vault without trade fee','无手续费金库')}</option><option value="standalone">{t('Single order without trade fee','无手续费单个订单')}</option></select></label>
          <button className="b-btn b-btn--brand" disabled={!!action.busy||exchange.pending||!assets.length}>{t('Continue','继续')}</button>
        </form></details>
      <h3>{t('Tokens held in Brant','存放在 Brant 内的代币')}</h3>
      {chosen?<form className="xc-form" onSubmit={event=>{event.preventDefault();void action.start('custody',async()=>{
          const {amount,operation}=withdrawal();
          if(!proof)throw Error(t('Choose the file created by the Brant proof tool.','请选择 Brant 证明工具生成的文件。'));
          return show(t('Recover tokens','恢复代币'),await exchange.prepareDirect({...operation,action:'withdraw',quantity:amount.toString()},proof),
            [[t('You receive','你将收到'),amountText(amount,chosen.market.decimals,8)+' '+chosen.market.symbol,true]]);
        });}}>
        <label>{t('Token','代币')}<select className="xc-input" value={chosen.market.id} onChange={event=>setToken(event.target.value)}>{launches.map(row=><option key={row.market.id} value={row.market.id}>{row.market.symbol}</option>)}</select></label>
        <label>{t('Amount','数量')}<input className="xc-input" required inputMode="decimal" value={quantity} onChange={event=>setQuantity(event.target.value)}/>
          <span className="xc-hint">{t('Available','可用')} {formatTokenAmount(BigInt(chosen.custody),chosen.market.decimals)} {chosen.market.symbol}</span></label>
        <button type="button" className="b-btn" onClick={()=>void save()}>{t('1. Save proof request','1. 保存证明请求')}</button>
        <label>{t('2. Proof file','2. 证明文件')}<input className="xc-input" type="file" accept=".json,application/json" onChange={event=>setProof(event.target.files?.[0])}/></label>
        <button className="b-btn b-btn--brand" disabled={!!action.busy||exchange.pending}>{t('3. Continue','3. 继续')}</button>
      </form>:holdings&&<p className="xc-hint">{t('This wallet has no tokens held in Brant.','此钱包没有存放在 Brant 内的代币。')}</p>}
      <h3>{t('Community rewards','社区奖励')}</h3>
      <button type="button" className="b-btn" disabled={!!action.busy||exchange.pending} onClick={()=>void action.start('claim',async()=>{const review=await exchange.prepareDirect({action:'claim',shards:[]});
        return show(t('Recover community rewards','恢复社区奖励'),review,[[t('Returned to your wallet','退回钱包'),ckbText(review.released??'0')+' CKB',true]]);})}>{t('Recover rewards directly through CKB','直接通过 CKB 恢复奖励')}</button>
      {message&&<p className="b-banner" data-tone="info" role="status">{message}</p>}
    </>}
  </section>;
}
