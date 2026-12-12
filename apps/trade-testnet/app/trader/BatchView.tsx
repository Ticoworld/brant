'use client';

import {useEffect,useState} from 'react';
import {useLocale} from '../i18n-provider';
import {AlertIcon,CheckIcon,ClockIcon,CopyIcon,Formation} from '../design/icons';
import './batch.css';

/**
 * Presentation of a batch buy. It holds no chain, wallet or protocol logic:
 * BatchBuyPanel owns every request, verification and signature and passes
 * plain values here. Accessible names that Codex's browser harness addresses
 * ("Batch buy", "Create batch", "Approve batch", ...) are kept verbatim in English.
 */
export type BatchStatus='forming'|'review'|'cancelled'|'expired'|'submitting'|'submitted'|'confirmed'|'rejected';
export type BatchTerms={receive:string;price:string;fee:string;change:string;maximum?:string};
export type BatchViewProps={
  symbol:string;
  status?:BatchStatus;          // undefined = no session yet
  restoring?:boolean;
  count?:number;approvals?:number;approved?:boolean;coordinator?:boolean;
  expires?:number;now?:number;  // epoch ms; `now` lets tests freeze the clock
  code?:string;hash?:string;
  terms?:BatchTerms;
  busy?:string;error?:string;
  quantity:string;maximum:string;join:string;
  onQuantity(v:string):void;onMaximum(v:string):void;onJoin(v:string):void;
  canCreate:boolean;canJoin:boolean;
  onAction(action:'create'|'join'|'freeze'|'approve'|'submit'|'cancel'):void;
  onReset():void;
};

const copy={
  en:{
    title:'Batch buy',tag:'Opt-in',
    intro:'Buy with other traders in one transaction and split the network fee.',
    steps:['Gather','Review','Approve','Settle'],
    quantity:'Batch quantity',maximum:'Maximum purchase price in CKB',maximumHint:'Your approval is capped at this price.',
    create:'Create batch',join:'Join batch',code:'Batch code',
    or:'Or join a batch',
    restoring:'Restoring batch…',
    forming:(n:number)=>`${n} joined`,
    review:(a:number,n:number)=>`${a} of ${n} approved`,
    submitting:'Checking with the chain',submitted:'Submitted. Waiting for canonical confirmation.',
    confirmed:'Batch confirmed',cancelled:'Batch cancelled',rejected:'Batch rejected',expired:'Batch expired',
    invite:'Invite code',copyCode:'Copy invite code',copied:'Copied',
    roleCoordinator:'You created this batch. You prepare and submit it.',
    roleMember:'The creator prepares and submits this batch.',
    expiresAt:'Closes',left:'left',
    needTwo:'Needs 2 or more traders.',
    waitCreator:'Waiting for the creator to prepare the review.',
    prepare:'Prepare batch review',
    receive:'You receive',price:'You pay',fee:'Your network fee',change:'CKB back to you',maximumSet:'Your max price',
    termsHint:'Your wallet signs exactly this.',
    approve:'Approve batch',approving:'Checking the review, then waiting for your wallet…',
    recorded:'Your approval is recorded. Waiting for the other wallets.',
    allApproved:'Everyone approved.',
    submit:'Submit batch',cancel:'Cancel batch',updating:'Updating…',
    tx:'Transaction',copyTx:'Copy transaction hash',
    another:'New batch',
    safe:'Brant requires every approval before submitting. Cancellation and expiry clear approvals stored by Brant. A fully signed copy can still settle while its inputs remain spendable.',
    locked:'A submitted batch cannot be cancelled.',
    endedCancelled:'Brant closed this review and cleared its stored approvals. A fully signed copy can still settle while its inputs remain spendable.',
    endedExpired:'The review deadline passed and Brant cleared its stored approvals. A fully signed copy can still settle while its inputs remain spendable.',
    endedRejected:'The chain rejected it. Your CKB was not spent.',
    pending:'Shown as confirmed only once the chain confirms it.',
    confirmedNote:'Settled. Balances refresh from the chain.',
    errorTitle:'Batch stopped',
    stepsLabel:'Batch progress',
    approvalsLabel:'Approvals received',
  },
  zh:{
    title:'批量买入',tag:'可选',
    intro:'与其他交易者在同一笔交易中买入，并分摊网络费用。',
    steps:['集合','审核','批准','结算'],
    quantity:'批量数量',maximum:'最高买入价格（CKB）',maximumHint:'你的批准以此价格为上限。',
    create:'创建批量',join:'加入批量',code:'批量代码',
    or:'或加入批量',
    restoring:'正在恢复批量…',
    forming:(n:number)=>`已加入 ${n} 人`,
    review:(a:number,n:number)=>`已批准 ${a} / ${n}`,
    submitting:'正在与链核对',submitted:'已提交，等待链确认。',
    confirmed:'批量已确认',cancelled:'批量已取消',rejected:'批量被拒绝',expired:'批量已过期',
    invite:'邀请码',copyCode:'复制邀请码',copied:'已复制',
    roleCoordinator:'此批量由你创建，由你准备并提交。',
    roleMember:'由创建者准备并提交此批量。',
    expiresAt:'截止',left:'剩余',
    needTwo:'至少需要 2 位交易者。',
    waitCreator:'等待创建者准备审核。',
    prepare:'准备批量审核',
    receive:'你将收到',price:'你支付',fee:'你的网络费用',change:'退回给你的 CKB',maximumSet:'你的最高价格',
    termsHint:'钱包将按此内容签名。',
    approve:'批准批量',approving:'正在检查审核，然后等待钱包…',
    recorded:'已记录你的批准，正在等待其他钱包。',
    allApproved:'所有人均已批准。',
    submit:'提交批量',cancel:'取消批量',updating:'正在更新…',
    tx:'交易',copyTx:'复制交易哈希',
    another:'新建批量',
    safe:'Brant 收到所有参与者的批准后才会提交。取消或过期会清除 Brant 保存的批准。只要交易输入仍可花费，已签全的交易仍可结算。',
    locked:'已提交的批量无法取消。',
    endedCancelled:'Brant 已关闭此审核并清除保存的批准。只要交易输入仍可花费，已签全的交易仍可结算。',
    endedExpired:'审核已过期，Brant 已清除保存的批准。只要交易输入仍可花费，已签全的交易仍可结算。',
    endedRejected:'链拒绝了该交易，你的 CKB 未被花费。',
    pending:'链确认后才会显示为已确认。',
    confirmedNote:'已结算，余额将从链上刷新。',
    errorTitle:'批量已停止',
    stepsLabel:'批量进度',
    approvalsLabel:'已收到的批准',
  },
};

const stepOf=(s?:BatchStatus)=>s===undefined?-1:s==='forming'?0:s==='review'?2:s==='confirmed'?4:3;

function clock(ms:number){
  const total=Math.max(0,Math.ceil(ms/1000)),m=Math.floor(total/60),s=total%60;
  return `${m}:${String(s).padStart(2,'0')}`;
}

function CopyButton({value,label,done}:{value:string;label:string;done:string}){
  const [ok,setOk]=useState(false);
  return <button type="button" className="batch-copy" aria-label={label} onClick={()=>{
    void navigator.clipboard?.writeText(value).then(()=>{setOk(true);setTimeout(()=>setOk(false),1600);}).catch(()=>{});
  }}>{ok?<><CheckIcon/><span>{done}</span></>:<CopyIcon/>}</button>;
}

export default function BatchView(p:BatchViewProps){
  const zh=useLocale().locale==='zh-CN',t=zh?copy.zh:copy.en;
  const [clockNow,setClockNow]=useState(()=>p.now??Date.now());
  const live=p.status==='forming'||p.status==='review';
  useEffect(()=>{
    if(p.now!==undefined){setClockNow(p.now);return;}
    if(!live)return;
    setClockNow(Date.now());
    const id=setInterval(()=>setClockNow(Date.now()),1000);
    return()=>clearInterval(id);
  },[live,p.now]);
  const {status}=p,busy=!!p.busy,count=p.count??0,approvals=p.approvals??0;
  const left=p.expires?p.expires-clockNow:0;
  const ended=status==='cancelled'||status==='expired'||status==='rejected';
  const headline=!status?'':status==='forming'?t.forming(count):status==='review'?t.review(approvals,count):
    status==='submitting'?t.submitting:status==='submitted'?t.submitted:status==='confirmed'?t.confirmed:
    status==='cancelled'?t.cancelled:status==='rejected'?t.rejected:t.expired;
  const tone=!status?'info':status==='confirmed'?'ok':ended?'warn':'info';
  const step=stepOf(status);
  return <section className="batch" aria-label={t.title} data-status={status??'setup'}>
    <header className="batch-head">
      <h3><Formation/>{t.title}</h3><span className="batch-tag">{t.tag}</span>
    </header>

    {!status&&!p.restoring&&<div className="batch-setup">
      <p className="batch-intro">{t.intro}</p>
      <div className="batch-fields">
        <label>{t.quantity}<input inputMode="decimal" value={p.quantity} onChange={e=>p.onQuantity(e.target.value)}/></label>
        <label>{t.maximum}<input inputMode="decimal" value={p.maximum} onChange={e=>p.onMaximum(e.target.value)}/><small>{t.maximumHint}</small></label>
      </div>
      <button type="button" className="b-btn b-btn--brand batch-cta" disabled={busy||!p.canCreate} onClick={()=>p.onAction('create')}>{t.create}</button>
      <div className="batch-or"><span>{t.or}</span></div>
      <div className="batch-join">
        <label>{t.code}<input value={p.join} spellCheck={false} autoComplete="off" onChange={e=>p.onJoin(e.target.value)}/></label>
        <button type="button" className="b-btn" disabled={busy||!p.canJoin||!p.join.trim()} onClick={()=>p.onAction('join')}>{t.join}</button>
      </div>
    </div>}

    {!status&&p.restoring&&<p role="status" className="batch-intro">{t.restoring}</p>}

    {status&&<>
      <ol className="batch-steps" aria-label={t.stepsLabel}>
        {t.steps.map((label,i)=><li key={label} data-state={i<step?'done':i===step?'active':'todo'} aria-current={i===step?'step':undefined}>
          <span aria-hidden="true">{i<step?<CheckIcon/>:i+1}</span>{label}</li>)}
      </ol>

      <div className="b-banner batch-status" data-tone={tone} role="status">
        {tone==='ok'?<CheckIcon/>:tone==='warn'?<AlertIcon/>:<ClockIcon/>}
        <div><strong>{headline}</strong>
          {status==='confirmed'&&<p>{t.confirmedNote}</p>}
          {status==='cancelled'&&<p>{t.endedCancelled}</p>}
          {status==='expired'&&<p>{t.endedExpired}</p>}
          {status==='rejected'&&<p>{t.endedRejected}</p>}
          {(status==='submitting'||status==='submitted')&&<p>{t.pending}</p>}
        </div>
      </div>

      {live&&<div className="batch-meter">
        <div className="batch-segments" role="img" aria-label={`${t.approvalsLabel}: ${approvals} / ${count}`}>
          {Array.from({length:Math.max(count,1)},(_,i)=><i key={i} data-on={status==='review'&&i<approvals?'1':undefined}/>)}
        </div>
        {p.expires&&<p className="batch-expiry"><ClockIcon/>
          <span>{t.expiresAt} <time dateTime={new Date(p.expires).toISOString()}>{new Date(p.expires).toLocaleTimeString()}</time></span>
          <strong className="batch-clock">{clock(left)} {t.left}</strong></p>}
      </div>}

      {live&&<p className="batch-role">{p.coordinator?t.roleCoordinator:t.roleMember}</p>}

      {status==='forming'&&p.code&&<div className="batch-invite">
        <div><span className="batch-k">{t.invite}</span>
          <output aria-label="Batch invite code" className="batch-code">{p.code}</output></div>
        <CopyButton value={p.code} label={t.copyCode} done={t.copied}/>
      </div>}

      {p.terms&&status==='review'&&<div className="batch-terms">
        <dl>
          <div><dt>{t.receive}</dt><dd>{p.terms.receive} {p.symbol}</dd></div>
          <div><dt>{t.price}</dt><dd>{p.terms.price} CKB</dd></div>
          <div><dt>{t.fee}</dt><dd>{p.terms.fee} CKB</dd></div>
          <div><dt>{t.change}</dt><dd>{p.terms.change} CKB</dd></div>
          {p.terms.maximum&&<div className="batch-dim"><dt>{t.maximumSet}</dt><dd>{p.terms.maximum} CKB</dd></div>}
        </dl>
        <small>{t.termsHint}</small>
      </div>}

      {p.hash&&<div className="batch-hash"><span className="batch-k">{t.tx}</span>
        <output aria-label="Batch transaction hash">{p.hash}</output>
        <CopyButton value={p.hash} label={t.copyTx} done={t.copied}/></div>}

      <div className="batch-actions">
        {status==='forming'&&p.coordinator&&<>
          <button type="button" className="b-btn b-btn--brand batch-cta" disabled={busy||count<2} onClick={()=>p.onAction('freeze')}>{t.prepare}</button>
          {count<2&&<small className="batch-hint">{t.needTwo}</small>}</>}
        {status==='forming'&&!p.coordinator&&<small className="batch-hint">{t.waitCreator}</small>}
        {status==='review'&&!p.approved&&<button type="button" className="b-btn b-btn--buy batch-cta" disabled={busy||!p.terms} onClick={()=>p.onAction('approve')}>{t.approve}</button>}
        {status==='review'&&p.approved&&approvals<count&&<p className="batch-hint" role="status">{t.recorded}</p>}
        {status==='review'&&p.approved&&approvals===count&&!p.coordinator&&<p className="batch-hint">{t.allApproved}</p>}
        {status==='review'&&p.coordinator&&<button type="button" className="b-btn b-btn--brand batch-cta" disabled={busy||approvals!==count} onClick={()=>p.onAction('submit')}>{t.submit}</button>}
        {live&&<button type="button" className="b-btn b-btn--quiet" disabled={busy} onClick={()=>p.onAction('cancel')}>{t.cancel}</button>}
        {(status==='confirmed'||ended)&&<button type="button" className="b-btn" disabled={busy} onClick={p.onReset}>{t.another}</button>}
      </div>
      {live&&<p className="batch-fine">{t.safe}</p>}
      {(status==='submitting'||status==='submitted')&&<p className="batch-fine">{t.locked}</p>}
    </>}

    {busy&&<p role="status" className="batch-busy"><span className="batch-spin" aria-hidden="true"/>{p.busy==='approve'?t.approving:t.updating}</p>}
    {p.error&&<div className="b-banner batch-error" data-tone="error" role="alert"><AlertIcon/><div><strong>{t.errorTitle}</strong><p>{p.error}</p></div></div>}

  </section>;
}
