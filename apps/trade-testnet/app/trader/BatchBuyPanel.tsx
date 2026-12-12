'use client';

import {useEffect,useRef,useState} from 'react';
import {useSigner} from '@ckb-ccc/connector-react';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {buildBatchReview} from '../../lib/v2-engine/batch-review.ts';
import {formatTokenAmount,parseTokenAmount} from '../../lib/v2-engine/denomination.ts';
import {fundingReservations,assertUnreserved} from '../../lib/v2-engine/funding-reservations-client.ts';
import {assertWalletFundingAvailable} from '../../lib/v2-engine/wallet-pending.ts';
import {verifyInitializationSignature} from '../../lib/v2-engine/initialization-signature.ts';
import type {Cell} from '../../lib/v2-engine/transaction.ts';
import type {BatchView as BatchStateView} from '../../lib/v2-engine/batch-state.ts';
import {formatCkb,parseCkb,pudgeReadBatch,type RpcCell,type PudgeRead} from './rpc';
import {useAccount} from './account-provider';
import type {MarketData} from './types';
import BatchView from './BatchView';

const transforms=cccA.JsonRpcTransformers;
type Terms={owner:string;index:number;quantity:string;amount:string;feeShare:string;change:string};
type Review={transaction:ReturnType<typeof transforms.transactionFrom>;terms:Terms[]};
type Session={id:string;status:'forming'|'review'|'cancelled'|'expired'|'submitting'|'submitted'|'confirmed'|'rejected';count:number;approvals:number;approved:boolean;coordinator:boolean;expires:number;hash?:string;block?:string;review?:Review;batch:BatchStateView};
type Saved={id:string;credential:string;quantity:string;maximum:string;funding:{txHash:string;index:string}};

async function checkReview(market:MarketData,session:Session,saved:Saved,owner:string){
  const review=session.review!;
  const tx=ccc.Transaction.from(transforms.transactionTo(review.transaction));
  const points=tx.inputs.map(({previousOutput})=>({tx_hash:previousOutput.txHash,index:ccc.numToHex(previousOutput.index)}));
  if(tx.hash()!==session.hash||points.length!==review.terms.length+4||points.length>20||
    !market.executionPoints||!market.executionPoints.every((point,index)=>points[index]&&
      ccc.OutPoint.from({txHash:point.tx_hash,index:point.index}).eq(tx.inputs[index].previousOutput)))throw Error('Market changed. Refresh the market before approving.');
  const reads:PudgeRead[]=[{method:'get_block_hash',params:['0x0']},...points.map(point=>({method:'get_live_cell',params:[point,true]}))];
  const [genesis,...live]=[...await pudgeReadBatch(reads.slice(0,16)),...(reads.length>16?await pudgeReadBatch(reads.slice(16)):[])];
  if(genesis!==market.genesis)throw Error('Wrong CKB network');
  const cells=live.map((row,index)=>{
    const result=row as {status:string;cell?:{output:RpcCell['output'];data:{content:string}}};
    if(result.status!=='live'||!result.cell)throw Error('A reviewed input changed');
    const output=transforms.cellOutputTo(result.cell.output as Parameters<typeof transforms.cellOutputTo>[0]);
    return {...output,capacity:BigInt(output.capacity),data:result.cell.data.content,outPoint:{txHash:points[index].tx_hash,index:points[index].index}};
  });
  const metadata=ccc.bytesFrom(tx.witnesses[points.length+1]);
  const view=new DataView(metadata.buffer,metadata.byteOffset,metadata.byteLength);
  if(metadata.length!==24*review.terms.length)throw Error('Invalid batch terms');
  const deps=market.manifest.deps;
  const secp=market.manifest.secpDependency;
  if(!secp)throw Error('Batch lock dependency unavailable');
  const verified=buildBatchReview({genesis:market.genesis,singletons:cells.slice(0,4) as unknown as [Cell,Cell,Cell,Cell],
    participants:cells.slice(4).map((funding,index)=>({funding,quantity:view.getBigUint64(24*index,true),maximum:view.getBigUint64(24*index+8,true)})),
    dependencies:[secp,...['market_smt','marker_candidate','custody_smt','custody_marker','xudt'].map(name=>deps[name])],
    proof:{old_root:'0x'+cells[2].data.slice(34),new_root:'0x'+tx.outputsData[2].slice(34),tip_outpoint:points[2],witness:tx.witnesses[points.length]},
    fee:1_000_000n});
  const actual=verified.participants.find(row=>row.owner===owner);
  const shown=review.terms.find(row=>row.owner===owner);
  if(!actual||!shown||actual.index!==shown.index||!tx.inputs[actual.index].previousOutput.eq(saved.funding)||
    String(actual.maximum)!==saved.maximum||String(actual.quantity)!==saved.quantity||String(actual.quantity)!==shown.quantity||
    String(actual.amount)!==shown.amount||String(actual.feeShare)!==shown.feeShare||String(actual.change)!==shown.change||
    verified.transaction.hash()!==tx.hash()||verified.transaction.witnesses.some((witness,index)=>witness!==tx.witnesses[index])||
    verified.transaction.witnesses.length!==tx.witnesses.length)throw Error('Batch transaction differs from the participant review');
  return {tx,actual,locks:verified.inputLocks};
}

export function BatchBuyPanel({market,onConfirmed}:{market:MarketData;onConfirmed:(hash:string)=>Promise<void>}){
  const account=useAccount(),signer=useSigner();
  const current=useRef(signer);current.current=signer;
  const [enabled,setEnabled]=useState(false),[saved,setSaved]=useState<Saved>(),[session,setSession]=useState<Session>();
  const [quantity,setQuantity]=useState('1'),[maximum,setMaximum]=useState(''),[code,setCode]=useState('');
  const [busy,setBusy]=useState(''),[error,setError]=useState('');
  const lock=useRef(false),notified=useRef('');
  const key='brant-batch:'+market.genesis+':'+market.id+':'+account.owner;
  useEffect(()=>{fetch('/api/v2/batch',{cache:'no-store'}).then(r=>r.json()).then(row=>setEnabled(row.enabled===true)).catch(()=>{});},[]);
  useEffect(()=>{
    setSession(undefined);
    try{setSaved(JSON.parse(localStorage.getItem(key)||'null')||undefined);}catch{setSaved(undefined);}
  },[key]);
  async function call(action:string,data:object={}):Promise<Session&{credential?:string}>{
    const response=await fetch('/api/v2/batch',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({action,market:market.id,id:saved?.id,credential:saved?.credential,...data}),signal:AbortSignal.timeout(45_000)});
    const body=await response.json().catch(()=>null);
    if(!response.ok)throw Error(body?.error||`Batch request unavailable (${response.status})`);
    return body;
  }
  useEffect(()=>{
    if(!saved||!enabled||!account.owner)return;
    let stopped=false;
    let timer:ReturnType<typeof setTimeout>;
    const poll=async()=>{
      try{
        if(!lock.current){
          const next=await call('status');
          if(!stopped&&!lock.current){
            setSession(next);
            if(next.status==='confirmed'&&next.hash&&notified.current!==next.hash){
              notified.current=next.hash;
              void onConfirmed(next.hash).catch(()=>{notified.current='';});
            }
          }
        }
      }catch(e){if(!stopped)setError((e as Error).message);}
      if(!stopped)timer=setTimeout(poll,session?.status==='confirmed'?12000:2000);
    };
    void poll();
    return()=>{stopped=true;clearTimeout(timer);};
  // Refresh only when session identity or polling cadence changes.
  },[key,saved,enabled,session?.status==='confirmed']);
  async function update(action:string){
    if(lock.current)return;
    lock.current=true;setBusy(action);setError('');
    try{
      if(action==='create'||action==='join'){
        if(!account.fundingHint)throw Error('Wait for a verified funding Cell');
        const terms={quantity:String(parseTokenAmount(quantity,market.token.decimals??0)),maximum:String(parseCkb(maximum)),
          funding:{txHash:account.fundingHint.txHash,index:String(account.fundingHint.index)}};
        const next=await call(action,{...terms,id:code.trim(),owner:account.owner});
        const record={...terms,id:next.id,credential:next.credential!};
        localStorage.setItem(key,JSON.stringify(record));setSaved(record);setSession(next);
      }else if(action==='approve'){
        if(!saved||!session?.review||!signer||Date.now()>=session.expires)throw Error('Batch review expired');
        assertWalletFundingAvailable(localStorage,market.genesis,account.owner);
        const [details,address,header,reservations]=await Promise.all([checkReview(market,session,saved,account.owner),
          signer.getRecommendedAddressObj(),signer.client.getHeaderByNumber(0),fundingReservations(market.genesis,account.owner)]);
        if(address.script.hash()!==account.owner||header?.hash!==market.genesis||current.current!==signer||Date.now()>=session.expires)throw Error('Wallet or review changed');
        assertUnreserved(reservations,saved.funding);
        const signed=await signer.signTransaction(details.tx.clone());
        if(current.current!==signer||Date.now()>=session.expires)throw Error('Wallet or review changed');
        verifyInitializationSignature(details.tx,signed,details.locks,details.actual.index,account.owner);
        setSession(await call(action,{hash:session.hash,transaction:transforms.transactionFrom(signed)}));
      }else setSession(await call(action,{hash:session?.hash}));
    }catch(e){setError((e as Error).message);}
    finally{lock.current=false;setBusy('');}
  }
  if(!enabled||account.state!=='ready'||market.manifest.format!=='brant-shared-pudge-market-v1')return null;
  const term=session?.review?.terms.find(row=>row.owner===account.owner);
  const decimals=market.token.decimals??0;
  return <BatchView symbol={market.token.symbol} status={session?.status} restoring={!!saved&&!session}
    count={session?.count} approvals={session?.approvals} approved={session?.approved} coordinator={session?.coordinator}
    expires={session?.expires} code={session?.id} hash={session?.hash}
    terms={term&&{receive:formatTokenAmount(BigInt(term.quantity),decimals),price:formatCkb(term.amount),fee:formatCkb(term.feeShare),change:formatCkb(term.change),
      maximum:saved?formatCkb(saved.maximum):undefined}}
    busy={busy} error={error} quantity={quantity} maximum={maximum} join={code}
    onQuantity={setQuantity} onMaximum={setMaximum} onJoin={setCode}
    canCreate={!!account.fundingHint} canJoin={!!account.fundingHint}
    onAction={action=>void update(action)}
    onReset={()=>{localStorage.removeItem(key);setSaved(undefined);setSession(undefined);}}/>;
}
