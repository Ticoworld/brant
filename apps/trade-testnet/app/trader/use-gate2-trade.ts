"use client";

import {useCallback,useEffect,useRef,useState} from 'react';
import {useSigner} from '@ckb-ccc/connector-react';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {toast} from 'sonner';
import {safeSigningError,waitForSubmission} from '../../lib/v2-engine/wallet-signing.ts';
import {TradeProofError,prepareLocalReview} from '../../lib/v2-engine/local-review.ts';
import {validateLiveSingletons} from '../../lib/v2-engine/live.ts';
import {quote} from '../../lib/v2-engine/curve.ts';
import {isIsolatedOmni,isolatedOmni,verifyIsolatedOmniSignature} from '../../lib/v2-engine/isolated-omnilock.ts';
import {verifyInitializationSignature} from '../../lib/v2-engine/initialization-signature.ts';
import {jqtMarket} from '../../lib/v2-engine/pudge-joyid-candidate-codes.ts';
import {isPudgeJoyIdMainKey} from '../../lib/v2-engine/pudge-joyid-candidate.ts';
import {isPudgeOmniLock} from '../../lib/v2-engine/pudge-omnilock';
import {jqtWallet,signJqtReview} from '../../lib/v2-engine/jqt-wallet.ts';
import {makeTradeAttempt,parseTradeAttempt,recheckTradeSettlement,saveTradeSettlement,submitJournaledTrade,tradeKey,verifySettlementAnchor,verifyTradeInclusion} from '../../lib/v2-engine/pudge-trade-journal.ts';
import {formatCkb,PUDGE_GENESIS,pudgeRpc,pudgeReadBatch} from './rpc';
import {assertWalletFundingAvailable} from '../../lib/v2-engine/wallet-pending.ts';
import {fundingReservations,assertInputsFree} from '../../lib/v2-engine/funding-reservations-client.ts';
import {retireSuperseded,supersededBy} from '../../lib/v2-engine/superseded-attempt.ts';
import {useAccount} from './account-provider';
import {useLocale} from '../i18n-provider';
import {copy} from './copy';
import type {MarketData,Side} from './types';

const clone=(tx:ccc.Transaction)=>ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(cccA.JsonRpcTransformers.transactionFrom(tx)));
const rpc=(method:string,params:unknown[])=>pudgeRpc(method,params);
function tradeTiming(hash:string,stage:string,at=Date.now(),detail?:string){
  console.info('Brant transaction timeline',JSON.stringify({hash,stage,at,detail}));
}

export function useGate2Trade(market:MarketData|null,refreshMarket:()=>Promise<void>,incorporate:(hash:string)=>Promise<void>){
  const signer=useSigner(),account=useAccount(),{locale}=useLocale(),active=useRef(signer);active.current=signer;
  const [busy,setBusy]=useState(false),[pending,setPending]=useState(false),[uncertain,setUncertain]=useState(false),[attemptRaw,setAttemptRaw]=useState(''),[revision,setRevision]=useState(0);
  const reconcileLock=useRef(false);
  const [failure,setFailure]=useState<{owner:string;message:string}|null>(null);
  const key=account.owner&&market?tradeKey(market.genesis,account.owner,market.id==='pudge-xudt'?undefined:market.identity):'';
  const currentKey=useRef(key);currentKey.current=key;
  useEffect(()=>{currentKey.current=key;return()=>{currentKey.current='';};},[key]);
  const [status,setStatus]=useState('');
  const [receipt,setReceipt]=useState('');
  const [inclusion,setInclusion]=useState<{key:string;hash:string;height:string}|null>(null);
  const broadcasting=useRef(false);
  const changeHint=useRef<import('../../lib/v2-engine/multi-funding.ts').FundingHint|undefined>(undefined);
  const [readiness,setReadiness]=useState('syncing');
  useEffect(()=>{
    if(!market?.identity)return;
    const shared=market.manifest.format==='brant-shared-pudge-market-v1';
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>;
    const poll=async()=>{
      try{
        const response=await fetch('/api/v2/pudge-proof?market='+encodeURIComponent(market.id),{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4000)])});
        const value=await response.json();
        if(!controller.signal.aborted)setReadiness(response.ok?value.status:'unavailable');
      }catch{if(!controller.signal.aborted)setReadiness('unavailable');}
      finally{if(!shared&&!controller.signal.aborted)timer=setTimeout(poll,3000);}
    };
    void poll();
    return()=>{controller.abort();clearTimeout(timer);};
  },[market?.identity]);
  const prepared=useRef<{key:string;signer:typeof signer;readyAt?:number;controller:AbortController;review:ReturnType<typeof prepareLocalReview>}|null>(null);
  const [,renderPreparation]=useState(0);
  const [failedQuote,setFailedQuote]=useState<{key:string;code:string}|null>(null);
  useEffect(()=>()=>prepared.current?.controller.abort(),[signer,account.owner,market?.identity,JSON.stringify(market?.executionPoints),market?.custodyRoot]);
  const quoteKey=(side:Side,quantity:bigint,amount:bigint)=>JSON.stringify([
    market?.genesis,market?.identity,market?.executionPoints,market?.custodyRoot,market?.manifest.initializationTransactionHash,
    account.owner,revision,side,quantity.toString(),amount.toString(),
  ]);
  const preparation=useCallback((side:Side,quantity:bigint,amount:bigint,key:string)=>{
    const previous=prepared.current;
    if(previous?.key===key&&previous.signer===signer&&!previous.controller.signal.aborted)return previous.review;
    if(!market||!signer)throw Error('Wallet or market is unavailable');
    previous?.controller.abort();
    const controller=new AbortController(),id=crypto.randomUUID();
    const started=performance.now();
    let lastStage='wallet';
    const change=changeHint.current;
    const fundingHint=change?.owner===account.owner&&change.genesis===market.genesis
      ?change:account.fundingHint;
    const review=(async()=>{
      const address=await signer.getRecommendedAddressObj();
      if(active.current!==signer||address.script.hash()!==account.owner)throw Error('Wallet changed during preparation');
      if(market.id===jqtMarket)await jqtWallet(signer,address.script);
      assertWalletFundingAvailable(localStorage,market.genesis,account.owner);
      const protectedPoints=await fundingReservations(market.genesis,account.owner);
      const signal=controller.signal;
      for(let attempt=0;;attempt++){
        try{return await prepareLocalReview(rpc,market.manifest,account.owner,side,quantity,address.script,
          (stage,ms)=>{lastStage=stage;console.info('Brant quote stage',id,stage,Math.round(ms));},fundingHint,amount,signal,protectedPoints,signer.client);}
        catch(error){
          const retry=error instanceof TradeProofError&&(error.status===429||(error.status===503&&error.retryAfterMs>0));
          if(signal.aborted||attempt||!retry||error.retryAfterMs>60000)throw error;
          await new Promise<void>((resolve,reject)=>{
            const abort=()=>{clearTimeout(timer);reject(signal.reason);};
            const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},Math.max(1500,error.retryAfterMs));
            signal.addEventListener('abort',abort,{once:true});
          });
          signal.throwIfAborted();
        }
      }
    })();
    const entry:{key:string;signer:typeof signer;readyAt?:number;controller:AbortController;review:typeof review}={key,signer,controller,review};
    prepared.current=entry;
    setFailedQuote(null);
    void review.then(()=>{
      entry.readyAt=Date.now();
      console.info('Brant quote timing',id,Math.round(performance.now()-started));
      if(prepared.current===entry&&!controller.signal.aborted){
        setFailure(null);renderPreparation(value=>value+1);
      }
    },error=>{
      if(prepared.current===entry&&!controller.signal.aborted){
        console.warn('Brant quote preparation unavailable',safeSigningError(error).message);
        prepared.current=null;
        const detail=error instanceof Error?error.message:'';
        const changed=/curve quote changed|price|stale custody/i.test(detail);
        const code=error instanceof TradeProofError&&error.status===429?'busy':error instanceof Error&&error.name==='TimeoutError'?'timeout':/funding|eligible live/i.test(detail)?'funding':changed?'changed':'proof';
        console.info('Brant quote failed after',id,lastStage,Math.round(performance.now()-started));
        setFailedQuote({key,code});
        if(code==='changed')void refreshMarket().catch(()=>{});
      }
    });
    return review;
  },[account.owner,account.fundingHint,market,signer,refreshMarket]);
  const prepareQuote=(side:Side,quantity:bigint,amount:bigint)=>{
    if(!market||!signer||account.state!=='ready'||pending||busy||document.hidden||localStorage.getItem(key))return;
    void preparation(side,quantity,amount,quoteKey(side,quantity,amount)).catch(()=>{});
  };
  const quoteStatus=(side:Side,quantity:bigint,amount:bigint)=>{
    const key=quoteKey(side,quantity,amount),entry=prepared.current;
    if(entry?.key===key&&entry.signer===signer&&entry.readyAt!==undefined&&!entry.controller.signal.aborted)return 'ready';
    return failedQuote?.key===key?'unavailable':'updating';
  };

  const cancelQuote=()=>{prepared.current?.controller.abort();prepared.current=null;};
  const quoteError=(side:Side,quantity:bigint,amount:bigint)=>failedQuote?.key===quoteKey(side,quantity,amount)?failedQuote.code:'';
  const dismissError=()=>{if(!pending)setFailure(null);};
  const reconcile=useCallback(async(silent=true)=>{
    if(!key||reconcileLock.current||broadcasting.current)return;
    const raw=localStorage.getItem(key);
    if(!raw)return;
    const current=()=>currentKey.current===key&&localStorage.getItem(key)===raw;
    reconcileLock.current=true;
    try{
      const attempt=parseTradeAttempt(raw);
      if(tradeKey(attempt.genesis,attempt.owner,attempt.market)!==key)throw Error('Trade journal owner or network mismatch');
      type TradeRpcResult={transaction?:unknown;tx_status?:{status?:string;reason?:string;block_hash?:string;block_number?:string}}|null;
      const statusReadStarted=performance.now();
      const row=await pudgeRpc<TradeRpcResult>('get_transaction',[attempt.txHash,'0x1'])
        .catch(()=>pudgeRpc<TradeRpcResult>('get_transaction',[attempt.txHash]));
      if(!current())return;
      const state=row?.tx_status?.status;
      if(state==='pending'||state==='proposed'){
        localStorage.setItem(key+':submitted',attempt.txHash);
        setInclusion(null);setReceipt('');setStatus(state);setUncertain(false);return;
      }
      if(state==='rejected'){
        if(await rpc('get_block_hash',['0x0'])!==attempt.genesis||!current())return;
        localStorage.removeItem(key);localStorage.removeItem(key+':submitted');
        setReceipt('');setAttemptRaw('');setPending(false);setUncertain(false);setStatus('rejected');
        const message=row?.tx_status?.reason||'Node rejected the transaction';
        setFailure({owner:account.owner,message});
        toast.error('Trade rejected',{description:message,id:attempt.txHash});
        return;
      }
      if(state!=='committed'){
        const winner=await supersededBy(attempt);
        if(!current())return;
        if(winner&&retireSuperseded(localStorage,key,raw)){
          setInclusion(null);setReceipt('');setAttemptRaw('');setPending(false);setUncertain(false);setStatus('rejected');
          const message=locale==='zh-CN'?'另一笔交易先成交，此交易未执行，未花费任何 CKB。':'Another transaction settled first, so this trade did not happen and spent nothing. Review the new price and try again.';
          setFailure({owner:account.owner,message});
          toast.error(locale==='zh-CN'?'交易未成交':'Trade did not settle',{description:message,id:attempt.txHash});
          cancelQuote();setRevision(value=>value+1);void refreshMarket().catch(()=>{});
          return;
        }
        setInclusion(null);setReceipt('');
        setStatus('unknown');setUncertain(true);return;
      }
      tradeTiming(attempt.txHash,'commitment-detected',Date.now(),String(Math.round(performance.now()-statusReadStarted)));
      let height:string;
      try{
        const full=row?.transaction?row:await pudgeRpc<TradeRpcResult>('get_transaction',[attempt.txHash]);
        tradeTiming(attempt.txHash,'committed-transaction-loaded');
        height=await verifyTradeInclusion(rpc,attempt,full);
      }
      catch(error){
        if(current()){setInclusion(null);setReceipt('');setStatus('rechecking');setUncertain(false);}
        throw error;
      }
      if(!current())return;
      localStorage.setItem(key+':submitted',attempt.txHash);
      if(!saveTradeSettlement(localStorage,key,raw,height))return;
      const notifiedKey=key+':notified';
      if(localStorage.getItem(notifiedKey)!==attempt.txHash){
        tradeTiming(attempt.txHash,'canonical-confirmation');
        localStorage.setItem(notifiedKey,attempt.txHash);
        toast.success(locale==='zh-CN'?'交易已确认':'Trade confirmed',{id:attempt.txHash});
      }
      // Funding selection independently verifies this committed output's lock,
      // data, capacity and liveness before it can enter a new review.
      changeHint.current={txHash:attempt.txHash,index:'0x4',owner:attempt.owner,genesis:attempt.genesis};
      setInclusion(previous=>previous?.key===key&&previous.hash===attempt.txHash&&previous.height===height?previous:{key,hash:attempt.txHash,height});
      cancelQuote();
      setReceipt(attempt.txHash);setStatus('confirmed');setUncertain(false);
      setFailure(null);setPending(false);setAttemptRaw('');setRevision(value=>value+1);
      try{
        await incorporate(attempt.txHash);
        tradeTiming(attempt.txHash,'execution-incorporated');
      }catch(error){
        if(currentKey.current===key)toast.error(error instanceof Error?error.message:'Market synchronization failed');
      }
    }catch(error){
      if(current()&&silent){setStatus(previous=>previous==='rechecking'?previous:'unknown');setUncertain(true);}
      if(current()&&!silent)toast.error('Unable to check trade status',{description:error instanceof Error?error.message:undefined});
    }finally{reconcileLock.current=false;}
  },[account.owner,key,locale,incorporate,refreshMarket]);

  useEffect(()=>{
    let generation=0;
    const sync=()=>{
      const version=++generation;
      const raw=key?localStorage.getItem(key):null;
      setFailure(null);setInclusion(null);
      setReceipt(!raw&&key?localStorage.getItem(key+':confirmed')||'':'');
      setStatus(raw&&localStorage.getItem(key+':submitted')?'submitted':'');
      setAttemptRaw(raw||'');setPending(!!raw);setUncertain(!!raw&&!localStorage.getItem(key+':submitted'));
      if(raw||!key)return;
      const saved=localStorage.getItem(key+':settled');
      if(saved)setStatus('rechecking');
      const current=()=>version===generation&&currentKey.current===key&&localStorage.getItem(key)===null&&localStorage.getItem(key+':settled')===saved;
      void recheckTradeSettlement(rpc,localStorage,key).then(settlement=>{
        if(settlement&&current()){
          setInclusion({key,...settlement});setStatus('confirmed');
        }
      },()=>{if(current())setStatus('rechecking');});
    };
    const onStorage=(event:StorageEvent)=>{if(event.key===key||event.key===key+':settled'||event.key===key+':confirmed'||event.key===key+':submitted')sync();};
    sync();
    window.addEventListener('storage',onStorage);
    return()=>{generation++;window.removeEventListener('storage',onStorage);};
  },[key]);
  useEffect(()=>{
    if(!pending||busy)return;
    void reconcile();
    const timer=setInterval(()=>void reconcile(),2000);
    return()=>clearInterval(timer);
  },[pending,busy,reconcile]);
  useEffect(()=>{if(key&&receipt)tradeTiming(receipt,'receipt-displayed');},[key,receipt]);

  const trade=useCallback(async(side:Side,quantity:bigint,quotedAmount:bigint)=>{
    if(busy)return;const started=performance.now(),clickedAt=Date.now();let broadcastHash:string|undefined;
    setBusy(true);setStatus('preparing');setFailure(null);
    try{
      if(!market||!signer||!await signer.isConnected())throw Error('Connect a supported Pudge wallet');
      if(account.state!=='ready'||account.owner===''||!key)throw Error('Wallet account or CKB balance is not verified');
      if(!navigator.locks)throw Error('Exclusive trade lock unavailable');
      await navigator.locks.request(`roveko-gate2-trade-${account.owner.toLowerCase()}`,{mode:'exclusive',ifAvailable:true},async lock=>{
        if(!lock)throw Error('Another trade action is in progress');
        assertWalletFundingAvailable(localStorage,market.genesis,account.owner);
        if(currentKey.current!==key)throw Error('Market changed before signing');
        if(localStorage.getItem(key)!==null)throw Error('A previous trade requires reconciliation');
        const current=active.current;if(!current||current!==signer||!await current.isConnected())throw Error('Wallet changed before preparation');
        const address=await current.getRecommendedAddressObj(),owner=address.script.hash();
        const walletGenesis=current.client.getHeaderByNumber(0);
        void walletGenesis.catch(()=>{});
        if(owner.toLowerCase()!==account.owner.toLowerCase())throw Error('Wallet account or network changed');
        const savedSettlement=localStorage.getItem(key+':settled');
        const settlementCheck=recheckTradeSettlement(rpc,localStorage,key);
        void settlementCheck.catch(()=>{});
        const cacheKey=quoteKey(side,quantity,quotedAmount);
        const review=await preparation(side,quantity,quotedAmount,cacheKey);
        const validationStarted=performance.now();
        try{
          assertInputsFree(await fundingReservations(market.genesis,owner),review.inputs,4);
          const [genesis]=await Promise.all([walletGenesis,validateReviewedInputs(review,side,quantity,quotedAmount),settlementCheck]);
          if(genesis?.hash?.toLowerCase()!==PUDGE_GENESIS)throw Error('Switch UTXO Global to Pudge and try again.');
        }catch(error){
          prepared.current=null;
          void refreshMarket();
          throw error;
        }
        console.info('Brant trade validation',Math.round(performance.now()-validationStarted));
        if(active.current!==current||!await current.isConnected()||(await current.getRecommendedAddressObj()).script.hash().toLowerCase()!==owner.toLowerCase())throw Error('Wallet changed during preparation');
        if(currentKey.current!==key)throw Error('Market changed before signing');
        const reviewedHash=review.transaction.hash();
        if(isIsolatedOmni(address.script,market.genesis)||(market.id===jqtMarket&&isPudgeOmniLock(address.script))){
          const accepted=window.confirm([
            market.id===jqtMarket?'Pudge MetaMask OmniLock':'Isolated MetaMask OmniLock (data1)',
            `${side==='buy'?'Buy':'Sell'} ${quantity} ${market.token.symbol} for ${formatCkb(review.amount)} CKB`,
            `Fee ${formatCkb(review.fee)} CKB · returned capacity ${formatCkb(review.transaction.outputs[4].capacity)} CKB`,
            `Owner address ${address}`, `CKB transaction ${reviewedHash}`,
          ].join('\n'));
          if(!accepted){setStatus('wallet-rejected');return;}
        }
        setStatus('awaiting-wallet');
        tradeTiming(reviewedHash,'click',clickedAt);
        tradeTiming(reviewedHash,'wallet-handoff');
        let signed:ccc.Transaction;
        try{signed=market.id===jqtMarket
          ?await signJqtReview(current,review.transaction,review.inputs,address.script,4,()=>validateReviewedInputs(review,side,quantity,quotedAmount))
          :await current.signTransaction(clone(review.transaction));}
        catch(error){
          const walletError=error as {code?:unknown;message?:unknown}|null;
          const message=typeof error==='string'?error:typeof walletError?.message==='string'?walletError.message:'';
          if(String(walletError?.code)==='4001'||/reject|denied|declined|cancel/i.test(message)){
            setStatus('wallet-rejected');return;
          }
          throw Error(message||'Wallet approval failed. Open UTXO Global and try again.');
        }
        prepared.current=null;
        setStatus('verifying');
        tradeTiming(reviewedHash,'signature-received');
        const ownerLock=address.script;
        if(isIsolatedOmni(ownerLock,market.genesis))await verifyIsolatedOmniSignature(review.transaction,signed,ownerLock,4,current.client);
        else if(market.id!==jqtMarket)verifyInitializationSignature(review.transaction,signed,review.inputs.map(cell=>({lock:ccc.Script.from(cell.lock as ccc.ScriptLike)})),4,owner);
        const [againGenesis,againRpcGenesis]=await Promise.all([
          current.client.getHeaderByNumber(0),
          pudgeRpc<string>('get_block_hash',['0x0']),
          settlementCheck.then(anchor=>verifySettlementAnchor(rpc,localStorage,key,savedSettlement,anchor)),
          validateReviewedInputs(review,side,quantity,quotedAmount),
        ]);
        if(!await current.isConnected()||(await current.getRecommendedAddressObj()).script.hash().toLowerCase()!==owner.toLowerCase()||active.current!==current||againGenesis?.hash?.toLowerCase()!==PUDGE_GENESIS||againRpcGenesis.toLowerCase()!==PUDGE_GENESIS)throw Error('Wallet or network changed after approval');
        if(currentKey.current!==key)throw Error('Market changed after approval');
        assertWalletFundingAvailable(localStorage,market.genesis,owner);
        assertInputsFree(await fundingReservations(market.genesis,owner),review.inputs,4);
        const record=makeTradeAttempt(PUDGE_GENESIS,owner,signed,market.id==='pudge-xudt'?undefined:market.identity);
        broadcasting.current=true;
        await submitJournaledTrade(localStorage,record,()=>waitForSubmission(()=>current.client.sendTransaction(signed)),raw=>{
          setAttemptRaw(raw);setPending(true);setUncertain(false);setStatus('broadcasting');
          broadcastHash=record.txHash;
          tradeTiming(broadcastHash,'broadcast-started');
        });
        setStatus('submitted');setUncertain(false);
        tradeTiming(record.txHash,'node-acknowledged');
        toast(locale==='zh-CN'?'交易已提交':'Trade submitted',{id:record.txHash,action:market.genesis===isolatedOmni.genesis?undefined:{label:copy(locale,'explorer'),onClick:()=>window.open('https://pudge.explorer.nervos.org/transaction/'+record.txHash,'_blank','noopener,noreferrer')}});
      });
    }catch(error){
      const uncertain=!!(key&&localStorage.getItem(key));
      const detail=safeSigningError(error).message;
      const message=uncertain?'Submission outcome unknown. Check the recorded transaction before trying again.':`Brant stopped before submission. ${detail}`;
      if(broadcastHash)tradeTiming(broadcastHash,'broadcast-failure',Date.now(),message);
      if(key&&localStorage.getItem(key)){setStatus('unknown');setUncertain(true);}
      else setStatus('failed');
      if(currentKey.current!==key||active.current!==signer)return;
      setFailure({owner:account.owner,message});
      toast.error(uncertain?'Submission status unknown':locale==='zh-CN'?'交易未完成':'Trade not submitted',{description:message});
    }finally{broadcasting.current=false;setBusy(false);}
  },[account.owner,account.state,busy,key,locale,market,signer,preparation,revision,refreshMarket]);

  return {inclusion:inclusion?.key===key?inclusion:null,trade,dismissError,prepareQuote,quoteStatus,quoteError,cancelQuote,readiness,busy,pending,uncertain,attemptRaw,reconcile,revision,status,receipt:key?receipt:'',error:failure?.owner===account.owner?failure.message:''};
}

async function validateReviewedInputs(review:Awaited<ReturnType<typeof prepareLocalReview>>,side:Side,quantity:bigint,amount:bigint){
  const funding=review.inputs[4];
  const calls=[
    {method:'get_block_hash',params:['0x0']},
    ...review.live.points.map(point=>({method:'get_live_cell',params:[point,true]})),
    {method:'get_live_cell',params:[{tx_hash:funding.outPoint.txHash,index:funding.outPoint.index},true]},
    ...review.transaction.cellDeps.map(dep=>({method:'get_live_cell',params:[
      {tx_hash:dep.outPoint.txHash,index:ccc.numToHex(dep.outPoint.index)},false,
    ]})),
  ];
  calls.push({method:'tx_pool_info',params:[]});
  const rows=await pudgeReadBatch(calls).catch(()=>Promise.all(calls.map(call=>rpc(call.method,call.params))));
  const fresh=validateLiveSingletons(review.live.points,PUDGE_GENESIS,rows[0],rows.slice(1,5));
  const fundingLive=rows[5] as typeof fresh.cells[number] extends infer Cell?{status:string;cell?:Cell}:never;
  const deps=rows.slice(6,6+review.transaction.cellDeps.length) as {status:string}[];
  const pool=rows.at(-1) as {min_fee_rate:string};
  if(deps.some(dep=>dep.status!=='live'))throw Error('A reviewed transaction dependency is unavailable');
  if(fresh.custodyRoot!==review.live.custodyRoot||quote(fresh.curve,side,quantity)!==amount)throw Error('Market or custody quote changed');
  if(fundingLive?.status!=='live'||!fundingLive.cell)throw Error('Reviewed funding is no longer live');
  for(const [index,input] of review.inputs.entries()){
    const cell=index===4?fundingLive.cell!:fresh.cells[index];
    if(BigInt(cell.output.capacity)!==input.capacity||cell.data.content.toLowerCase()!==input.data.toLowerCase()||scriptHash(cell.output.lock)!==ccc.Script.from(input.lock as ccc.ScriptLike).hash().toLowerCase()||scriptHash(cell.output.type)!==(input.type?ccc.Script.from(input.type as ccc.ScriptLike).hash().toLowerCase():''))throw Error('A reviewed trade input changed');
  }
  if(pool){
    const tx=clone(review.transaction);
    const owner=ccc.Script.from(funding.lock as ccc.ScriptLike);
    tx.witnesses[4]=ccc.WitnessArgs.from({lock:'0x'+'00'.repeat(isPudgeJoyIdMainKey(owner)?1000:(isIsolatedOmni(owner,PUDGE_GENESIS)||isPudgeOmniLock(owner))?85:65)}).toHex();
    const rate=BigInt(pool.min_fee_rate)*2n;
    const fee=review.inputs.reduce((total,input)=>total+input.capacity,0n)-tx.outputs.reduce((total,output)=>total+output.capacity,0n);
    if(rate<2000n||rate>200000n||tx.estimateFee(rate)>fee)throw Error('Trade fee is insufficient or outside review bounds');
  }
}

function scriptHash(script:unknown){if(!script)return '';const value=script as {code_hash:string;hash_type:string;args:string};return ccc.Script.from({codeHash:value.code_hash,hashType:value.hash_type as ccc.HashType,args:value.args}).hash().toLowerCase();}
