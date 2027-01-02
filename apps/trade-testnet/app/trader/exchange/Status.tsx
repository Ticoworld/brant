"use client";

import {AlertIcon,CheckIcon,ClockIcon,ExternalIcon} from '../../design/icons';
import {heldChange} from '../../../lib/v2-engine/exchange-held';
import {ckbText,explorer,friendly,useText,type Review} from './client';
import type {Exchange} from './use-exchange';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {StaleReview} from './use-exchange';

/** What happened to the last approval, in one line, with the way forward. */
export function TransactionStatus({exchange}:{exchange:Exchange}){
  const {t}=useText(),{active,saved,direct,directPhase,stage,notice,walletError,outcome}=exchange;
  const trade=!active?.detail?.action||active.detail.action==='curveTrade'||active.detail.action==='sweep',recovered=!!active?.detail?.direct;
  const label=!active?undefined:({
    submitted:[t('Confirming on CKB. This usually takes under a minute.','正在 CKB 上确认，通常不到一分钟。'),'info'],
    confirmed:[(outcome?outcome+' ':'')+t('Confirmed on CKB.','已在 CKB 确认。'),'ok'],
    'competing-spend':[recovered||!trade?t('Another transaction used these funds first, so this one did not go through. Check your balances before trying again.','这些资金已先被另一笔交易使用，因此本次未成功。请先核对余额再重试。'):t('Another trade used that price first. Your funds were not spent. Try again at the new price.','该价格已被其他交易抢先使用，你的资金未被使用。请按新价格重试。'),'warn'],
  } as Record<string,[string,string]>)[active.state];
  return <>
    {walletError&&<p className="b-banner" data-tone="warn" role="alert"><AlertIcon/>{walletError}</p>}
    {label&&<div className="b-banner xc-status" data-tone={label[1]} role="status">
      {label[1]==='ok'?<CheckIcon/>:label[1]==='warn'?<AlertIcon/>:<ClockIcon/>}
      <div><p>{label[0]}</p><p className="xc-status-actions">
        <a href={explorer(active!.receipt&&active!.state==='competing-spend'?active!.receipt:active!.txHash)} target="_blank" rel="noreferrer">{t('View transaction','查看交易')}<ExternalIcon/></a>
        {active!.state==='submitted'&&saved&&<button type="button" disabled={!!stage} onClick={()=>void exchange.retry()}>{t('Send again','重新发送')}</button>}
        {active!.state!=='submitted'&&<button type="button" onClick={exchange.dismiss}>{t('Dismiss','关闭')}</button>}
      </p></div>
    </div>}
    {direct&&<div className="b-banner xc-status" data-tone="info" role="status"><ClockIcon/><div>
      <p>{directPhase==='missing'?t('CKB has not received your recovery yet. It is saved here and is being sent again.','CKB 尚未收到你的恢复交易。交易已保存在此，正在重新发送。')
        :directPhase==='offline'?t('No CKB node is answering. Your signed recovery is saved here, and this page keeps trying.','没有 CKB 节点响应。已签名的恢复交易保存在此，页面会继续重试。')
        :t('Your recovery is confirming on CKB. This usually takes under a minute, and this page updates by itself.','恢复交易正在 CKB 上确认，通常不到一分钟，页面会自动更新。')}</p>
      <p className="xc-status-actions"><a href={explorer(direct.txHash)} target="_blank" rel="noreferrer">{t('View transaction','查看交易')}<ExternalIcon/></a>
        {directPhase!=='confirming'&&<button type="button" disabled={!!stage} onClick={()=>void exchange.resendDirect()}>{t('Send again','重新发送')}</button>}
        {directPhase==='missing'&&<button type="button" disabled={!!stage} onClick={exchange.discardDirect}>{t('Start over','重新开始')}</button>}</p></div></div>}
    {notice&&<p className="b-banner" data-tone="info" role="status">{notice}</p>}
    {exchange.preparationOnly&&<p className="b-banner" data-tone="warn" role="status">{t('This preview shows live prices and quotes. Sending transactions is turned off here.','此预览显示实时价格和报价，但已关闭交易发送。')}</p>}
  </>;
}

export type SummaryRow=[label:string,value:string,strong?:boolean];
export type Pending={title:string;review:Review;rows:SummaryRow[];confirm:string;done:string;direct?:boolean;note?:string};

/** Prepare, show and approve one non-trading action such as a withdrawal or a new vault. */
export function useAction(exchange:Exchange){
  const {t}=useText();
  const [pending,setPending]=useState<Pending>();
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const open=useRef<Pending>(undefined);open.current=pending;
  const source=useRef<()=>Promise<Pending>>(undefined);
  const release=exchange.release;
  useEffect(()=>()=>{if(open.current&&!open.current.direct)release(open.current.review.id);},[release]);
  const start=async(name:string,make:()=>Promise<Pending>)=>{
    if(busy)return;
    setBusy(name);setError('');source.current=make;
    try{setPending(await make());}catch(cause){setError(friendly(cause,t));}finally{setBusy('');}
  };
  const cancel=()=>{if(pending&&!pending.direct)release(pending.review.id);setPending(undefined);setError('');};
  const confirm=async()=>{
    if(!pending)return;
    setError('');
    try{
      await(pending.direct?exchange.approveDirect(pending.review,pending.done):exchange.approve(pending.review,pending.done));
      setPending(undefined);return true;
    }catch(cause){
      if(cause instanceof StaleReview&&source.current){
        setPending(undefined);await start('refresh',source.current);
      }
      setError(friendly(cause,t));
    }
  };
  return {pending,busy,error,start,cancel,confirm,setError};
}
export type Action=ReturnType<typeof useAction>;

type Say=(en:string,cn:string)=>string;
/** Every CKB effect of a review, taken from the exact transaction that gets signed. */
export function costRows(review:Review,exchange:Exchange,t:Say):SummaryRow[]{
  const rows:SummaryRow[]=[],owner=exchange.wallet?.owner;
  const held=owner?heldChange(review,owner):0n;
  if(held>0n)rows.push([t('CKB kept with your tokens (yours, freed when they leave)','随代币存放的 CKB（仍归你所有，代币转出后释放）'),ckbText(held,8)+' CKB']);
  if(held<0n)rows.push([t('CKB freed from your token balance','从代币余额中释放的 CKB'),'+'+ckbText(-held,8)+' CKB']);
  rows.push([t('Network fee','网络费用'),ckbText(review.fee,8)+' CKB']);
  if(review.accounting){
    const change=BigInt(review.accounting.walletOutput)-BigInt(review.accounting.walletInput)-held;
    rows.push([t('Change in your spendable CKB','可用 CKB 变化'),(change<0n?'−':'+')+ckbText(change<0n?-change:change,8)+' CKB',true]);
  }
  return rows;
}

export function ActionSheet({action,exchange}:{action:Action;exchange:Exchange}){
  const {t}=useText(),{pending}=action,dialog=useRef<HTMLDialogElement>(null);
  const asking=exchange.stage==='wallet';
  // A modal blocks everything behind it, including the approval box JoyID adds to the page when its window is blocked.
  useLayoutEffect(()=>{
    const element=dialog.current;
    if(!pending||!element)return;
    if(element.open)element.close();
    if(asking)element.show();else element.showModal();
  },[pending,asking]);
  if(!pending)return action.error?<p className="b-banner" data-tone="error" role="alert"><AlertIcon/>{action.error}</p>:null;
  const waiting=exchange.stage;
  return <>{asking&&<div className="xc-sheet-shade"/>}<dialog ref={dialog} className="xc-sheet" aria-labelledby="xc-sheet-title" onCancel={event=>{event.preventDefault();if(!waiting)action.cancel();}}>
    <h2 id="xc-sheet-title">{pending.title}</h2>
    <dl className="xc-rows">{pending.rows.map(([label,value,strong])=><div key={label} data-strong={strong}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {pending.note&&<p className="xc-hint">{pending.note}</p>}
    {action.error&&<p className="b-banner" data-tone="error" role="alert">{action.error}</p>}
    <div className="xc-sheet-actions">
      <button type="button" className="b-btn" disabled={!!waiting} onClick={action.cancel}>{t('Cancel','取消')}</button>
      <button type="button" className="b-btn b-btn--brand" aria-busy={!!waiting} disabled={!!waiting||exchange.preparationOnly} onClick={()=>void action.confirm()}>
        {waiting==='checking'?t('Checking…','正在检查…'):waiting==='wallet'?t('Approve in your wallet…','请在钱包中批准…'):waiting==='submitting'?t('Sending…','正在发送…'):pending.confirm}</button>
    </div>
  </dialog></>;
}
