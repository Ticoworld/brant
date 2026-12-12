"use client";
import {useRef,useState} from 'react';
import BatchView,{type BatchStatus,type BatchTerms} from '../../trader/BatchView';
import {ThemeToggle} from '../../design/theme';

/**
 * Simulated batch service and wallets (fixture data only, no chain, no wallet, no network).
 * It drives the real BatchView through every state the integrated BatchBuyPanel can show.
 * It does NOT exercise BatchBuyPanel's verification or signing logic.
 */
type S={status?:BatchStatus;count:number;approvals:number;approved:boolean;coordinator:boolean;expires:number;hash?:string;error?:string;busy?:string};
const HASH='0x5275309887c3e26abbaaa8efa25a217f9da713cf0af74907890f288e47b56f8e';
const CODE='9f3a7c20d41b85e6a0c97f12b3d84e5f6a1c2b3d4e5f6071';
const TERMS:BatchTerms={receive:'1',price:'19',fee:'0.00333334',change:'180.99666666',maximum:'500'};
const empty:S={count:0,approvals:0,approved:false,coordinator:false,expires:0};

export default function Fixture(){
  const [s,setS]=useState<S>(empty);
  const [quantity,setQuantity]=useState('1'),[maximum,setMaximum]=useState('500'),[join,setJoin]=useState('');
  const [declineWallet,setDecline]=useState(false);
  const log=useRef<string[]>([]);
  const [,bump]=useState(0);
  const note=(m:string)=>{log.current=[m,...log.current].slice(0,8);bump(n=>n+1);};
  const set=(p:Partial<S>|((prev:S)=>Partial<S>))=>setS(prev=>({...prev,...(typeof p==='function'?p(prev):p)}));
  const busy=async(name:string,fn:()=>void,ms=500)=>{set({busy:name,error:undefined});await new Promise(r=>setTimeout(r,ms));fn();set({busy:''});};
  function action(a:'create'|'join'|'freeze'|'approve'|'submit'|'cancel'){
    note('panel action: '+a);
    if(a==='create')void busy(a,()=>set({status:'forming',count:1,approvals:0,approved:false,coordinator:true,expires:Date.now()+300_000}));
    if(a==='join')void busy(a,()=>set({status:'forming',count:2,approvals:0,approved:false,coordinator:false,expires:Date.now()+300_000}));
    if(a==='freeze')void busy(a,()=>set({status:'review',approvals:0,approved:false,hash:HASH,expires:Date.now()+120_000}));
    if(a==='approve')void busy(a,()=>{
      if(declineWallet)set({error:'The wallet request was declined. Nothing was signed.'});
      else set(prev=>({approved:true,approvals:prev.approvals+1}));
    },1200);
    if(a==='submit')void busy(a,()=>set({status:'submitted'}));
    if(a==='cancel')void busy(a,()=>set({status:'cancelled',approvals:0,approved:false}));
  }
  const live=s.status==='forming'||s.status==='review';
  return <div className="lab" style={{maxWidth:980}}>
    <header className="lab-head"><div><span className="lab-tag">Fixture harness · not part of the public product</span>
      <h1>Batch buy fixture</h1>
      <p>Simulated batch service and wallets. The panel on the left is the real presentation component; the controls on the right stand in for other participants and the chain.</p></div><ThemeToggle label={n=>`Switch to ${n} theme`}/></header>
    <div className="lab-split" style={{alignItems:'start'}}>
      <div style={{maxWidth:420}}>
        <BatchView symbol="RVK" status={s.status} count={s.count} approvals={s.approvals} approved={s.approved} coordinator={s.coordinator}
          expires={s.expires||undefined} code={s.status?CODE:undefined} hash={s.hash&&s.status!=='forming'?s.hash:undefined}
          terms={s.status==='review'?TERMS:undefined} busy={s.busy} error={s.error}
          quantity={quantity} maximum={maximum} join={join} onQuantity={setQuantity} onMaximum={setMaximum} onJoin={setJoin}
          canCreate canJoin onAction={action} onReset={()=>setS(empty)}/>
      </div>
      <aside className="lab-ticket" aria-label="Fixture controls">
        <div className="lab-ticket-top"><strong>Fixture controls</strong><span>simulation</span></div>
        <div className="lab-col">
          <label style={{display:'flex',gap:8,alignItems:'center'}}><input type="checkbox" checked={declineWallet} onChange={e=>setDecline(e.target.checked)}/> Wallet declines the next approval</label>
          <button className="b-btn b-btn--sm" disabled={s.status!=='forming'} onClick={()=>{set(prev=>({count:prev.count+1}));note('another participant joined');}}>Another participant joins</button>
          <button className="b-btn b-btn--sm" disabled={s.status!=='forming'||s.coordinator||s.count<2} onClick={()=>{set({status:'review',approvals:0,approved:false,hash:HASH,expires:Date.now()+120_000});note('creator prepared the review');}}>Creator prepares the review</button>
          <button className="b-btn b-btn--sm" disabled={s.status!=='review'} onClick={()=>{set(prev=>({approvals:Math.min(prev.count,prev.approvals+1)}));note('another wallet approved');}}>Another wallet approves</button>
          <button className="b-btn b-btn--sm" disabled={!live} onClick={()=>{set({status:'expired',approvals:0,approved:false});note('window closed');}}>Window expires</button>
          <button className="b-btn b-btn--sm" disabled={s.status!=='submitted'} onClick={()=>{set({status:'confirmed'});note('chain confirmed canonically');}}>Chain confirms</button>
          <button className="b-btn b-btn--sm" disabled={s.status!=='submitted'} onClick={()=>{set({status:'rejected'});note('chain rejected');}}>Chain rejects</button>
          <button className="b-btn b-btn--sm" disabled={!live} onClick={()=>{set({error:'Market changed. Refresh the market before approving.'});note('market changed');}}>Market changes</button>
          <button className="b-btn b-btn--sm" onClick={()=>{set({error:'Batch request unavailable (503)'});note('service error');}}>Service error</button>
        </div>
        <ol className="lab-note" aria-label="Fixture log" style={{marginTop:12,paddingInlineStart:18}}>{log.current.map((l,i)=><li key={i}>{l}</li>)}</ol>
      </aside>
    </div>
  </div>;
}
