"use client";
import {useState} from 'react';
import {AlertIcon,CheckIcon,ClockIcon,LockIcon,Formation} from '../design/icons';
import {ThemeToggle} from '../design/theme';

type State={id:string;label:string;tone:'idle'|'info'|'warn'|'error'|'ok';cta:string;ctaDisabled?:boolean;title:string;body:string;steps?:number;uncertain?:boolean;action?:string};
const walletStates:State[]=[
  {id:'disconnected',label:'Wallet disconnected',tone:'idle',cta:'Connect Wallet',title:'Connect to trade',body:'Browsing needs no wallet. Connect a Pudge wallet to see balances and trade.'},
  {id:'connecting',label:'Connecting',tone:'info',cta:'Connecting wallet…',ctaDisabled:true,title:'Waiting for your wallet',body:'Approve the connection in your wallet. Nothing is signed or sent.'},
  {id:'wrong-network',label:'Wrong network',tone:'warn',cta:'Switch to Pudge',title:'Your wallet is on another network',body:'Brant testnet runs on CKB Pudge. Switch networks in your wallet, then retry.',action:'Retry'},
  {id:'account-changed',label:'Account changed',tone:'warn',cta:'Review account',title:'Wallet account changed',body:'Balances, quotes and any prepared transaction were cleared. Nothing was submitted from the previous account.'},
  {id:'insufficient',label:'Insufficient funds',tone:'error',cta:'Buy',ctaDisabled:true,title:'Not enough eligible CKB',body:'This trade needs one eligible funding Cell of at least 212 CKB. Your largest is 120 CKB.',action:'Prepare trading funds'},
];
const tradeStates:State[]=[
  {id:'quote',label:'Preparing quote',tone:'info',cta:'Preparing…',ctaDisabled:true,title:'Verifying this exact trade',body:'Brant is checking the quote against current chain state.',steps:0},
  {id:'changed',label:'Price changed',tone:'warn',cta:'Refresh quote',title:'The market moved',body:'Average price changed from 22.0 to 22.8 CKB. Review the new terms before approving. Brant never reprices silently.',action:'Refresh quote'},
  {id:'approval',label:'Awaiting approval',tone:'info',cta:'Approve in wallet',ctaDisabled:true,title:'Approve in your wallet',body:'Check the amounts in your wallet match the review. You can reject there.',steps:1},
  {id:'rejected',label:'Rejected in wallet',tone:'idle',cta:'Buy',title:'You rejected the request',body:'Nothing was submitted and no funds moved. You can request a new quote.',action:'Dismiss'},
  {id:'submitting',label:'Submitting',tone:'info',cta:'Submitting…',ctaDisabled:true,title:'Validating and broadcasting',body:'The signed transaction is checked against the approved terms before it is sent.',steps:2},
  {id:'uncertain',label:'Outcome uncertain',tone:'warn',cta:'Check status',title:'We could not confirm the result',body:'The transaction may or may not have been accepted. Do not repeat the trade. Check status reconciles against the chain.',steps:3,uncertain:true,action:'Check status'},
  {id:'confirmed',label:'Confirmed',tone:'ok',cta:'Buy',title:'Confirmed on-chain',body:'Shown only after canonical confirmation and reconciliation. View the transaction in the explorer.',action:'View in explorer'},
];
const swatches=[['bg','Background'],['sunken','Sunken'],['surface','Surface'],['raised','Raised'],['hover','Hover'],['line','Hairline'],['line-strong','Border'],['ink','Ink'],['ink-2','Ink 2'],['muted','Muted'],['faint','Faint']];
const brand=[['brand','Collar'],['brand-strong','Collar strong'],['brand-soft','Collar soft'],['brand-line','Collar line']];
const fin=[['buy','Buy / gain'],['buy-soft','Buy soft'],['sell','Sell / loss'],['sell-soft','Sell soft'],['warn','Warning'],['warn-soft','Warning soft']];
const Sw=({items}:{items:string[][]})=><div className="lab-swatches">{items.map(([v,n])=><div key={v}><i style={{background:`var(--${v})`}}/><b>{n}</b><code>--{v}</code></div>)}</div>;
const ex=(c:string)=><div className="lab-steps">{['Prepare','Approve in wallet','Submit','Confirm on-chain'].map((s,i)=><span key={s}>{i+1}. {s}</span>)}</div>;
void ex;

function TicketState({s}:{s:State}){
  const tone=s.tone==='idle'?undefined:s.tone;
  return <div className="lab-ticket">
    <div className="lab-ticket-top"><strong>Trade</strong><span>RVK / CKB</span></div>
    <div className="lab-seg"><span data-on="buy">Buy</span><span>Sell</span></div>
    {s.steps!==undefined&&<ol className="trade-progress">{['Prepare','Approve in wallet','Submit','Confirm on-chain'].map((l,i)=><li key={l} data-state={i<s.steps!?'done':i===s.steps?(s.uncertain?'uncertain':'active'):'todo'}><span>{i<s.steps!?'✓':i+1}</span>{l}</li>)}</ol>}
    <div className="b-banner" data-tone={tone} role="status">{s.tone==='ok'?<CheckIcon/>:s.tone==='info'?<ClockIcon/>:<AlertIcon/>}<div><strong>{s.title}</strong><p>{s.body}</p>{s.action&&<button type="button" className="lab-link">{s.action}</button>}</div></div>
    <button type="button" className={`b-btn ${s.id==='disconnected'||s.id==='connecting'?'b-btn--brand':'b-btn--buy'}`} disabled={s.ctaDisabled} style={{width:'100%',minHeight:52}}>{s.cta}</button>
  </div>;
}

function Gallery({title,states}:{title:string;states:State[]}){
  const [i,setI]=useState(0);
  return <section className="lab-block"><h3>{title}</h3>
    <div className="lab-split"><div role="tablist" aria-label={title} className="lab-list">{states.map((s,n)=><button key={s.id} role="tab" aria-selected={i===n} onClick={()=>setI(n)}>{s.label}</button>)}</div><TicketState s={states[i]}/></div></section>;
}

const batchStages=[
  {k:'collect',t:'Collecting participants',d:'The batch is open. Your order is not committed until you approve exact terms.',tone:'info',meta:'Window closes in 0:42'},
  {k:'review',t:'Review your fill',d:'Exact quantity, average price, fee and the expiry of this approval. These cannot change after you sign.',tone:'info',meta:'Approval valid until 14:03:20 UTC'},
  {k:'approve',t:'Approve in your wallet',d:'You are signing only your own participant leg. Others cannot move your funds beyond these terms.',tone:'info',meta:'1 of 1 signature required from you'},
  {k:'wait',t:'Waiting for other participants',d:'Settlement needs every listed participant to approve. Your funds stay in your wallet until settlement is confirmed.',tone:'info',meta:'3 of 5 approved'},
  {k:'expiry',t:'Batch expired',d:'Not enough approvals arrived before expiry. No settlement is possible with your approval. [CONFIRM WITH CODEX: wording depends on whether the approval can still be replayed]',tone:'warn',meta:'Expired 14:03:20 UTC'},
  {k:'settle',t:'Settling',d:'The combined transaction is submitted. It shows as confirmed only after canonical confirmation.',tone:'info',meta:'Submitted, awaiting confirmation'},
  {k:'cancel',t:'Cancellation',d:'Before you sign, leaving is free. After you sign, cancellation guarantees are those the protocol actually provides. [CONFIRM WITH CODEX: exact guarantee before this copy ships]',tone:'warn',meta:'Guarantee: pending protocol confirmation'},
];
function Batch(){
  const [i,setI]=useState(3);const s=batchStages[i];
  return <section className="lab-block"><h3>Batch trading: participant journey (prototype, not a working feature)</h3>
    <div className="lab-split"><div role="tablist" aria-label="Batch stage" className="lab-list">{batchStages.map((b,n)=><button key={b.k} role="tab" aria-selected={i===n} onClick={()=>setI(n)}>{n+1}. {b.t}</button>)}</div>
    <div className="lab-ticket"><div className="lab-ticket-top"><strong>Batch buy</strong><span>RVK / CKB · illustrative</span></div>
      <dl className="lab-kv"><div><dt>You buy</dt><dd>12 RVK</dd></div><div><dt>Average price</dt><dd>22.4 CKB</dd></div><div><dt>Network fee</dt><dd>0.0 CKB</dd></div><div><dt>Participants</dt><dd>5 listed</dd></div></dl>
      <div className="b-banner" data-tone={s.tone as 'info'|'warn'}><ClockIcon/><div><strong>{s.t}</strong><p>{s.d}</p><small>{s.meta}</small></div></div>
      <div className="lab-progressbar" aria-label="Approvals"><i style={{width:`${i===3?60:i>=5?100:20}%`}}/></div></div></div>
    <p className="lab-note">Presentation requirements for Codex: per-participant approval state, the exact signed terms (quantity, price, fee), an absolute expiry timestamp, participant count and approvals received, settlement transaction hash once known, and an explicit machine-readable cancellation guarantee. The UI will render only guarantees the API states.</p></section>;
}

function Liquidity(){
  return <section className="lab-block"><h3>Liquidity (future design, illustrative values)</h3>
    <div className="lab-banner-future"><LockIcon/>Not available. Shown only to fix the design language. All numbers are placeholders.</div>
    <div className="lab-grid3">
      <div className="b-panel lab-card"><h4>Funded order</h4><dl className="lab-kv"><div><dt>You sell</dt><dd>100 RVK</dd></div><div><dt>Limit price</dt><dd>25 CKB</dd></div><div><dt>Funds locked</dt><dd>100 RVK</dd></div><div><dt>Expires</dt><dd>7 days</dd></div></dl><p className="lab-note">Resting orders supplement executable quotes. An empty book is shown as empty.</p></div>
      <div className="b-panel lab-card"><h4>Liquidity position</h4><dl className="lab-kv"><div><dt>Committed</dt><dd>— CKB</dd></div><div><dt>Fees earned (realized)</dt><dd>— CKB</dd></div><div><dt>Worst-case exposure</dt><dd>Stated in tokens and CKB</dd></div><div><dt>Withdrawal</dt><dd>Independent path, qualified per market</dd></div></dl><p className="lab-note">No APY headline. Returns are shown only as realized fees over a stated period.</p></div>
      <div className="b-panel lab-card"><h4>Risk disclosure</h4><ul className="lab-list-plain"><li>Price can move against the position.</li><li>Fees are earned only from genuine trades.</li><li>Withdrawal availability depends on market qualification.</li></ul></div>
    </div></section>;
}
function Community(){
  return <section className="lab-block"><h3>Community (future design, illustrative values)</h3>
    <div className="lab-banner-future"><LockIcon/>Not available. A community never needs to launch a token to participate.</div>
    <div className="lab-grid3">
      <div className="b-panel lab-card"><h4>Community page</h4><p className="lab-note">Curated existing markets, defined active traders, realized volume, attributable fees earned by the community.</p><dl className="lab-kv"><div><dt>Curated markets</dt><dd>3</dd></div><div><dt>Active traders (30d, defined)</dt><dd>—</dd></div><div><dt>Eligible fees earned</dt><dd>— CKB</dd></div></dl></div>
      <div className="b-panel lab-card"><h4>Attribution link</h4><div className="lab-code">brant.example/?c=your-code</div><p className="lab-note">Discloses what is attributed and when fees become eligible. Self-referral and related accounts are excluded.</p></div>
      <div className="b-panel lab-card"><h4>Campaign</h4><p className="lab-note">Time-bounded, opt-in, ranked on eligible activity, reviewed for manipulation. No guaranteed rewards.</p><dl className="lab-kv"><div><dt>Window</dt><dd>14 days</dd></div><div><dt>Ranking basis</dt><dd>Eligible fees</dd></div><div><dt>Reward</dt><dd>Not guaranteed</dd></div></dl></div>
    </div></section>;
}

export default function Lab(){
  return <div className="lab">
    <header className="lab-head"><div><span className="lab-tag"><Formation/>Design lab · not part of the public product</span><h1>Brant design system</h1><p>Tokens, components, interaction states and future-capability prototypes. Static specification; no wallet, no chain access.</p></div><ThemeToggle label={n=>`Switch to ${n} theme`}/></header>
    <section className="lab-block"><h3>Brand colour (identity only; never a financial meaning)</h3><Sw items={brand}/></section>
    <section className="lab-block"><h3>Financial semantics (separate from brand)</h3><Sw items={fin}/></section>
    <section className="lab-block"><h3>Surface and text ladder</h3><Sw items={swatches}/></section>
    <section className="lab-block"><h3>Type</h3>
      <div className="lab-type"><p style={{font:'600 40px var(--font-display)'}}>Space Grotesk 40 — headings, prices</p><p style={{font:'600 20px var(--font-display)'}}>Space Grotesk 20 — section titles</p><p>Geist 14 — interface text, labels and table cells with tabular figures 0123456789</p><p style={{fontSize:12,color:'var(--muted)'}}>Geist 12 — captions and provenance</p></div></section>
    <section className="lab-block"><h3>Controls</h3><div className="lab-row">
      <button className="b-btn b-btn--brand">Brand action</button><button className="b-btn b-btn--buy">Buy</button><button className="b-btn b-btn--sell">Sell</button><button className="b-btn">Secondary</button><button className="b-btn" disabled>Disabled</button>
      <div className="b-tabs" role="tablist" style={{minWidth:260}}><button role="tab" aria-selected="true">Tab</button><button role="tab" aria-selected="false">Tab</button></div></div>
      <div className="lab-col" style={{marginTop:16}}>{(['info','ok','warn','error'] as const).map(t=><div key={t} className="b-banner" data-tone={t}><AlertIcon/>{t} banner: inline, never floating, never colour alone.</div>)}</div></section>
    <Gallery title="Wallet states" states={walletStates}/>
    <Gallery title="Transaction states" states={tradeStates}/>
    <Batch/><Liquidity/><Community/>
  </div>;
}
