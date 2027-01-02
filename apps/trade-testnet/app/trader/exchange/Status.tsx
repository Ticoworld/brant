"use client";

import {AlertIcon,CheckIcon,ClockIcon,ExternalIcon} from '../../design/icons';
import {brief,ckbText,explorer,friendly,useText,type Review} from './client';
import type {Exchange} from './use-exchange';
import {useEffect,useRef,useState} from 'react';
import {StaleReview} from './use-exchange';

/** What happened to the last approval, in one line, with the way forward. */
export function TransactionStatus({exchange}:{exchange:Exchange}){
  const {t}=useText(),{active,saved,direct,stage,notice,walletError}=exchange;
  const label=!active?undefined:({
    submitted:[t('Confirming on CKB. This usually takes under a minute.','正在 CKB 上确认，通常不到一分钟。'),'info'],
    confirmed:[t('Confirmed on CKB.','已在 CKB 确认。'),'ok'],
    'competing-spend':[t('Another trade used that price first. Your funds were not spent. Try again at the new price.','该价格已被其他交易抢先使用，你的资金未被使用。请按新价格重试。'),'warn'],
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
      <p>{t('A recovery you signed is waiting for confirmation.','你签名的恢复交易正在等待确认。')} <code>{brief(direct.txHash)}</code></p>
      <p className="xc-status-actions"><button type="button" disabled={!!stage} onClick={()=>void exchange.checkDirect(false)}>{t('Check again','再次检查')}</button>
        <button type="button" disabled={!!stage} onClick={()=>void exchange.checkDirect(true)}>{t('Send again','重新发送')}</button></p></div></div>}
    {notice&&<p className="b-banner" data-tone="info" role="status">{notice}</p>}
    {exchange.preparationOnly&&<p className="b-banner" data-tone="warn" role="status">{t('This preview shows live prices and quotes. Sending transactions is turned off here.','此预览显示实时价格和报价，但已关闭交易发送。')}</p>}
  </>;
}

export type SummaryRow=[label:string,value:string,strong?:boolean];
export type Pending={title:string;review:Review;rows:SummaryRow[];confirm:string;direct?:boolean;note?:string};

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
      await(pending.direct?exchange.approveDirect(pending.review):exchange.approve(pending.review));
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

export const networkRow=(review:Review,t:(en:string,cn:string)=>string):SummaryRow=>[t('Network fee','网络费用'),ckbText(review.fee,8)+' CKB'];

export function ActionSheet({action,exchange}:{action:Action;exchange:Exchange}){
  const {t}=useText(),{pending}=action,dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const element=dialog.current;if(pending&&element&&!element.open)element.showModal();},[pending]);
  if(!pending)return action.error?<p className="b-banner" data-tone="error" role="alert"><AlertIcon/>{action.error}</p>:null;
  const waiting=exchange.stage;
  return <dialog ref={dialog} className="xc-sheet" aria-labelledby="xc-sheet-title" onCancel={event=>{event.preventDefault();if(!waiting)action.cancel();}}>
    <h2 id="xc-sheet-title">{pending.title}</h2>
    <dl className="xc-rows">{pending.rows.map(([label,value,strong])=><div key={label} data-strong={strong}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {pending.note&&<p className="xc-hint">{pending.note}</p>}
    {action.error&&<p className="b-banner" data-tone="error" role="alert">{action.error}</p>}
    <div className="xc-sheet-actions">
      <button type="button" className="b-btn" disabled={!!waiting} onClick={action.cancel}>{t('Cancel','取消')}</button>
      <button type="button" className="b-btn b-btn--brand" aria-busy={!!waiting} disabled={!!waiting||exchange.preparationOnly} onClick={()=>void action.confirm()}>
        {waiting==='checking'?t('Checking…','正在检查…'):waiting==='wallet'?t('Approve in your wallet…','请在钱包中批准…'):waiting==='submitting'?t('Sending…','正在发送…'):pending.confirm}</button>
    </div>
  </dialog>;
}
