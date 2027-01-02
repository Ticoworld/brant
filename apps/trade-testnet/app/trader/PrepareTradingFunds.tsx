"use client";
import {useEffect,useRef,useState} from 'react';
import {useSigner} from '@ckb-ccc/connector-react';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {discoverFunding} from '../../lib/v2-engine/multi-funding';
import {prepareConsolidation} from '../../lib/v2-engine/consolidation';
import {fundingReservations,assertUnreserved} from '../../lib/v2-engine/funding-reservations-client';
import {retireSuperseded,supersededBy} from '../../lib/v2-engine/superseded-attempt.ts';
import {verifyInitializationLive} from '../../lib/v2-engine/initialization-live';
import {verifyInitializationSignature} from '../../lib/v2-engine/initialization-signature';
import {assertWalletFundingAvailable} from '../../lib/v2-engine/wallet-pending';
import {requestWalletTransactionSignature,safeSigningError,type WalletSigningStage} from '../../lib/v2-engine/wallet-signing';
import {PUDGE_GENESIS,pudgeRpc,formatCkb} from './rpc';
import {useAccount} from './account-provider';

type Review={transaction:ccc.Transaction;inputs:Awaited<ReturnType<typeof discoverFunding>>;total:bigint;fee:bigint;dependency:{outPoint:{txHash:string;index:string};dataHash:string};destination:string};
const clone=(tx:ccc.Transaction)=>ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(cccA.JsonRpcTransformers.transactionFrom(tx)));
const key=(owner:string)=>`brant-consolidation-v1:${PUDGE_GENESIS}:${owner.toLowerCase()}`;
const rpc=(method:string,params:unknown[])=>pudgeRpc(method,params);

export default function PrepareTradingFunds(){
 const signer=useSigner(),account=useAccount();
 const [review,setReview]=useState<Review|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const active=useRef(signer);active.current=signer;
 const journalKey=account.owner?key(account.owner):'';
 const [pending,setPending]=useState(false);
 useEffect(()=>{setReview(null);setPending(Boolean(journalKey&&localStorage.getItem(journalKey)));},[journalKey]);
 async function reconcile(){
  if(!journalKey)return;
  const raw=localStorage.getItem(journalKey);if(!raw){setPending(false);return;}
  const record=JSON.parse(raw);if(record.genesis!==PUDGE_GENESIS||record.owner!==account.owner||!/^0x[0-9a-f]{64}$/.test(record.hash))throw Error('Funding preparation record requires review');
  const expected=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(record.transaction));
  if(expected.hash()!==record.hash||expected.outputs.length!==1||expected.outputs[0].lock.hash()!==account.owner||expected.outputs[0].type||expected.outputsData[0]!=='0x')throw Error('Funding preparation record differs');
  const row=await rpc('get_transaction',[record.hash]) as any;
  if(!['pending','proposed','committed'].includes(row?.tx_status?.status)&&await supersededBy({genesis:record.genesis,txHash:record.hash,transaction:record.transaction})){
   if(retireSuperseded(localStorage,journalKey,raw)){setPending(false);setMessage('Another transaction used this CKB first, so nothing was combined. Refreshing wallet balance.');await account.refresh();}
   return;
  }
  if(row?.tx_status?.status==='rejected')throw Error('Funding transaction was rejected. Review the saved transaction before retrying.');
  if(row?.tx_status?.status!=='committed'||!row.transaction||!row.tx_status.block_hash){setMessage('Funding transaction is awaiting confirmation.');return;}
  const confirmed=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(row.transaction));
  if(confirmed.hash()!==record.hash||confirmed.witnesses.join()!==expected.witnesses.join())throw Error('Confirmed funding transaction differs');
  const header=await rpc('get_header',[row.tx_status.block_hash]) as any;
  if(!header?.number||header.hash!==row.tx_status.block_hash||await rpc('get_block_hash',[header.number])!==header.hash)throw Error('Funding confirmation is not canonical');
  const live=await rpc('get_live_cell',[{tx_hash:record.hash,index:'0x0'},true]) as any;
  if(live?.status!=='live'||!live.cell||BigInt(live.cell.output.capacity)!==expected.outputs[0].capacity||live.cell.output.type||live.cell.data.content!=='0x'||ccc.Script.from({codeHash:live.cell.output.lock.code_hash,hashType:live.cell.output.lock.hash_type,args:live.cell.output.lock.args}).hash()!==account.owner)throw Error('Combined funding Cell is unavailable or changed');
  if(localStorage.getItem(journalKey)!==raw)throw Error('Funding record changed during reconciliation');
  localStorage.removeItem(journalKey);setPending(false);setMessage('Funding confirmed. Refreshing wallet balance.');await account.refresh(BigInt(header.number));
 }
 useEffect(()=>{if(!pending)return;const timer=setInterval(()=>void reconcile().catch(e=>setMessage(String(e.message||e))),8000);return()=>clearInterval(timer);},[pending,journalKey,account.owner]);
 async function run(){
  if(busy||!signer||!account.owner)return;setBusy(true);setMessage('');
  let signingStage:WalletSigningStage|undefined;
  try{
   if(!navigator.locks)throw Error('Wallet funding lock unavailable');
   await navigator.locks.request(`roveko-gate2-trade-${account.owner.toLowerCase()}`,{mode:'exclusive',ifAvailable:true},async lock=>{
    if(!lock)throw Error('Another wallet action is in progress');
    assertWalletFundingAvailable(localStorage,PUDGE_GENESIS,account.owner);
    const current=signer,addr=await current.getRecommendedAddressObj(),owner=addr.script.hash();
    const checkWallet=async()=>{const [connected,address,genesis,nodeGenesis]=await Promise.all([current.isConnected(),current.getRecommendedAddressObj(),current.client.getHeaderByNumber(0),rpc('get_block_hash',['0x0'])]);if(active.current!==current||!connected||address.script.hash()!==owner||owner!==account.owner||genesis?.hash!==PUDGE_GENESIS||nodeGenesis!==PUDGE_GENESIS)throw Error('Wallet account or network changed');};
    await checkWallet();
    if(!review){
     const reservations=await fundingReservations(PUDGE_GENESIS,owner);
     const cells=await discoverFunding(rpc,rpc,{codeHash:addr.script.codeHash,hashType:addr.script.hashType,args:addr.script.args});
     const block=await rpc('get_block_by_number',['0x0']) as any;if(block?.header?.hash!==PUDGE_GENESIS||!block.transactions?.[1]?.hash)throw Error('Network dependency unavailable');
     const point={txHash:block.transactions[1].hash,index:'0x0'};const dep=await rpc('get_live_cell',[{tx_hash:point.txHash,index:point.index},true]) as any;
     if(dep?.status!=='live'||!dep.cell?.data?.content)throw Error('Network dependency unavailable');
     const pool=await rpc('tx_pool_info',[]) as any;const rate=BigInt(pool.min_fee_rate)*2n;
     const plan=prepareConsolidation(cells,addr.script,{outPoint:point,depType:'depGroup'},rate,[...reservations]);
     const dependency={outPoint:point,dataHash:ccc.hashCkb(dep.cell.data.content)};
     await verifyInitializationLive(rpc,PUDGE_GENESIS,plan.inputs.map(c=>({...c,type:undefined})),[dependency]);await checkWallet();
     setReview({...plan,dependency,destination:addr.toString()});return;
    }
    for(const cell of review.inputs)assertUnreserved(await fundingReservations(PUDGE_GENESIS,owner),cell.outPoint);
    await verifyInitializationLive(rpc,PUDGE_GENESIS,review.inputs.map(c=>({...c,type:undefined})),[review.dependency]);await checkWallet();
    const signed=await requestWalletTransactionSignature(current,clone(review.transaction),stage=>{signingStage=stage;});
    signingStage=undefined;
    verifyInitializationSignature(review.transaction,signed,review.inputs,0,owner);
    await verifyInitializationLive(rpc,PUDGE_GENESIS,review.inputs.map(c=>({...c,type:undefined})),[review.dependency]);await checkWallet();
    const reservations=await fundingReservations(PUDGE_GENESIS,owner);for(const cell of review.inputs)assertUnreserved(reservations,cell.outPoint);
    assertWalletFundingAvailable(localStorage,PUDGE_GENESIS,owner);
    const hash=signed.hash();localStorage.setItem(journalKey,JSON.stringify({version:1,genesis:PUDGE_GENESIS,owner,hash,transaction:cccA.JsonRpcTransformers.transactionFrom(signed)}));
    setPending(true);setReview(null);void account.refresh();const sent=await current.client.sendTransaction(signed);if(sent!==hash)throw Error('Submission uncertain; reconcile the saved transaction.');
    setMessage('Funding transaction submitted. Waiting for confirmation.');await reconcile();
   });
  }catch(error){
   const {message:detail,code}=safeSigningError(error);
   if(signingStage&&(code==='4001'||code==='USER_REJECTED'||/user (?:denied|rejected)|wallet (?:declined|rejected)|cancelled|canceled/i.test(detail))){
    setMessage('Wallet approval was cancelled. Review the funding transaction and try again.');
   }else{
    const stage=signingStage??'Funding preparation';
    setMessage(`${stage} failed. ${detail}${code?` (code ${code})`:''}`);
   }
  }finally{setBusy(false);}
 }
 const useful=account.balanceState==='ready'&&account.eligibleCapacity!==''&&account.availableToTrade!==''&&BigInt(account.eligibleCapacity)>BigInt(account.availableToTrade)+61n*100_000_000n+1_000_000n;
 if(!useful&&!review&&!pending&&!message)return null;
 return <section className="preview-funding"><h3>Prepare trading funds</h3><p>Combine eligible CKB Cells into one Cell owned by your wallet. This requires a separate wallet approval.</p>{review&&<dl><dt>Input capacity</dt><dd>{formatCkb(review.total)} CKB</dd><dt>Combined capacity</dt><dd>{formatCkb(review.total-review.fee)} CKB</dd><dt>Network fee</dt><dd>{formatCkb(review.fee)} CKB</dd><dt>Destination</dt><dd className="break-all">{review.destination}</dd></dl>}{!pending&&(useful||review)&&<button type="button" disabled={busy||account.balanceState!=='ready'} onClick={()=>void run()}>{review?'Approve funding preparation':'Review funding preparation'}</button>}{review&&<button type="button" disabled={busy} onClick={()=>setReview(null)}>Cancel review</button>}{pending&&<button type="button" disabled={busy} onClick={()=>void reconcile().catch(e=>setMessage(String(e.message||e)))}>Check confirmation</button>}{message&&<p role="status">{message}</p>}</section>;
}
