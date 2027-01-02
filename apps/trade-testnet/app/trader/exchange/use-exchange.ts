"use client";

import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {useSigner} from '@ckb-ccc/connector-react';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {useAccount} from '../account-provider';
import {ExchangeCkbClient} from '../../../lib/v2-engine/exchange-client';
import {verifyExchangeManifest,type ExchangeManifest} from '../../../lib/v2-engine/exchange-manifest';
import {directExchangeReceipt} from '../../../lib/v2-engine/exchange-direct-receipt';
import {signFundedOrderReview} from '../../../lib/v2-engine/funded-order-review';
import {safeSigningError,walletDeclined} from '../../../lib/v2-engine/wallet-signing';
import {qualifyExchangeWallet} from '../../../lib/v2-engine/exchange-wallet';
import {prepareExchangeOperation} from '../../../lib/v2-engine/exchange-operations';
import {parseExchangeOperation} from '../../../lib/v2-engine/exchange-request';
import {custodyProof} from '../../../lib/v2-engine/custody-proof';
import {directNode,reachableNode,sendSigned} from '../../../lib/v2-engine/direct-node';
import {api,BrantOffline,friendly,useText,type RawTx,type Review,type Status} from './client';

export type ExchangeConfig={manifest:ExchangeManifest;directRpc:string;fallbackRpc?:string;preparationOnly?:boolean};
export type ExchangeWallet={signer:ccc.Signer;owner:ccc.Script;joyWitnessBytes?:number};
export type Stage=''|'checking'|'wallet'|'submitting';
type Direct={txHash:string;signed:RawTx;done?:string};
type Saved={id:string;txHash:string;signed:RawTx;done?:string};
/** A recovery is normally confirming. `missing` means no node has it, and `offline` that no node answered. */
export type DirectPhase='confirming'|'missing'|'offline';
/** The saved review can no longer settle. Callers prepare a new one and ask again. */
export class StaleReview extends Error{}

const methods=cccA.JsonRpcTransformers;
const settled=['confirmed','competing-spend','expired','released'];
const raw=(review:Review)=>({tx:ccc.Transaction.from(methods.transactionTo(review.transaction)),fee:BigInt(review.fee),walletIndex:review.walletIndex,
  inputs:review.inputs.map(cell=>({...cell,capacity:BigInt(cell.capacity)}))});
function session(){
  const key='brant.exchange.session';
  let value=sessionStorage.getItem(key);
  if(!value||!/^[0-9a-f-]{36}$/.test(value)){value=crypto.randomUUID();sessionStorage.setItem(key,value);}
  return value;
}

/** One wallet, one review journal and one approval path for every exchange screen. */
/** True only when the chain itself rejected the approval and the server confirms it never went out.
 * Anything less certain keeps the approval saved, because it may still be on its way. */
async function neverSent(error:unknown,id:string){
  if(!/TransactionFailedToVerify/.test(String(error)))return false;
  const status=await api<Status>({action:'status',id}).catch(()=>undefined);
  return status?.state==='reviewed'||status?.state==='expired';
}

export function useExchange({manifest,directRpc,fallbackRpc,preparationOnly}:ExchangeConfig){
  const connected=useSigner(),account=useAccount(),{t}=useText();
  const [wallet,setWallet]=useState<ExchangeWallet>();
  const [walletError,setWalletError]=useState('');
  const [active,setActive]=useState<Status>();
  const [saved,setSaved]=useState<Saved>();
  const [direct,setDirect]=useState<Direct>();
  const [directPhase,setDirectPhase]=useState<DirectPhase>('confirming');
  const nodes=useMemo(()=>fallbackRpc?[directRpc,fallbackRpc]:[directRpc],[directRpc,fallbackRpc]);
  const chain=useMemo(()=>directNode(nodes),[nodes]);
  const outcomes=useRef(new Map<string,string>());
  const [stage,setStage]=useState<Stage>('');
  const [version,setVersion]=useState(0);
  const [notice,setNotice]=useState('');
  const lock=useRef(false);
  const genesis=manifest.genesis;
  const key=wallet?`brant.exchange.${genesis}.${wallet.owner.hash()}`:'';
  const directKey=wallet?`brant.exchange.direct.${genesis}.${wallet.owner.hash()}`:'';
  const refreshAccount=account.refresh;

  useEffect(()=>{
    let current=true;
    setWallet(undefined);setWalletError('');setActive(undefined);setSaved(undefined);setDirect(undefined);setNotice('');
    if(connected)void(async()=>{
      const owner=(await connected.getRecommendedAddressObj()).script;
      await qualifyExchangeWallet(connected,genesis,owner);
      if(current)setWallet({owner,signer:connected,joyWitnessBytes:connected.signType===ccc.SignerSignType.JoyId?969:undefined});
    })().catch(error=>{if(current)setWalletError(friendly(error,t));});
    return()=>{current=false;};
  },[connected,genesis,account.owner,t]);

  /** Drop an approval that the chain rejected before it was sent, and free its funds. */
  const forget=useCallback((id:string)=>{
    localStorage.removeItem(key);setSaved(undefined);setActive(undefined);
    void api({action:'release',id}).catch(()=>{});
  },[key]);

  /** What CKB shows for a signed transaction when Brant cannot say. */
  const observe=useCallback(async(status:Status,signed?:RawTx):Promise<Status>=>{
    const receipt=await directExchangeReceipt(chain.node,genesis,status.txHash,signed?.inputs??[]);
    return receipt.state==='confirmed'||receipt.state==='competing-spend'?{...status,state:receipt.state,receipt:receipt.receipt}:status;
  },[chain,genesis]);
  /** Brant normally delivers an approval. If it is down, the same signed transaction goes straight to CKB. */
  const deliver=useCallback(async(approval:Saved):Promise<Status>=>{
    try{return await api<Status>({action:'submit',id:approval.id,signed:approval.signed});}
    catch(error){
      if(!(error instanceof BrantOffline))throw error;
      const waiting={id:approval.id,txHash:approval.txHash,state:'submitted',message:''};
      const seen=await observe(waiting,approval.signed);
      if(seen.state==='submitted')await sendSigned(chain.node,approval.txHash,approval.signed);
      return seen;
    }
  },[chain,observe]);

  // A wallet approval survives reloads. Deliver it again, then ask the chain what happened.
  useEffect(()=>{
    if(!key)return;
    let current=true;
    void(async()=>{
      const local=localStorage.getItem(directKey);
      if(local&&current){
        const attempt=JSON.parse(local) as Direct;
        if(attempt.done)outcomes.current.set(attempt.txHash,attempt.done);
        setDirect(attempt);
      }
      const stored=localStorage.getItem(key);
      if(stored){
        const approval=JSON.parse(stored) as Saved;
        if(!current)return;
        if(approval.done)outcomes.current.set(approval.id,approval.done);
        setSaved(approval);
        setActive({id:approval.id,txHash:approval.txHash,state:'submitted',message:''});
        const status=await deliver(approval).catch(async error=>{
          if(current&&await neverSent(error,approval.id))forget(approval.id);
          throw error;
        });
        if(current)setActive(status);
      }else{
        const [attempt]=await api<Status[]>({action:'recover',owner:wallet!.owner.hash()});
        if(current&&attempt)setActive(attempt);
      }
    })().catch(error=>{if(current&&!(error instanceof BrantOffline))setNotice(friendly(error,t));});
    return()=>{current=false;};
  },[key]);

  useEffect(()=>{
    if(active?.state!=='submitted')return;
    let current=true,polling=false;
    const timer=setInterval(()=>{
      if(document.hidden||polling)return;
      polling=true;
      void api<Status>({action:'status',id:active.id}).catch(error=>{
        if(!(error instanceof BrantOffline))throw error;
        return observe(active,saved?.signed);
      }).then(status=>{
        if(current&&status.state!=='submitted'&&status.state!=='reviewed')setActive(status);
      }).catch(()=>{}).finally(()=>{polling=false;});
    },4_000);
    return()=>{current=false;clearInterval(timer);};
  },[active,observe,saved]);

  // Follow a recovery until CKB settles it. Nobody should have to press a button to learn that it worked.
  useEffect(()=>{
    if(!direct)return;
    let current=true,sent=Date.now(),timer:ReturnType<typeof setTimeout>|undefined;
    setDirectPhase('confirming');
    const watch=async()=>{
      try{
        const receipt=await directExchangeReceipt(chain.node,genesis,direct.txHash,direct.signed.inputs);
        if(!current)return;
        if(receipt.state==='confirmed'||receipt.state==='competing-spend'){
          localStorage.removeItem(directKey);setDirect(undefined);setNotice('');
          setActive({id:direct.txHash,txHash:direct.txHash,state:receipt.state,receipt:receipt.receipt,message:'',detail:{direct:true}});
          return;
        }
        if(receipt.state==='pending')setDirectPhase('confirming');
        else if(Date.now()-sent>20_000){
          // A node can drop a waiting transaction. Sending it again is free and can never spend twice.
          setDirectPhase('missing');sent=Date.now();
          await sendSigned(chain.node,direct.txHash,direct.signed).then(()=>{if(current)setDirectPhase('confirming');},()=>{});
        }
      }catch{if(current)setDirectPhase('offline');}
      if(current)timer=setTimeout(watch,5_000);
    };
    timer=setTimeout(watch,1_500);
    return()=>{current=false;clearTimeout(timer);};
  },[direct,directKey,chain,genesis]);

  useEffect(()=>{
    if(!active||!key||!settled.includes(active.state))return;
    const stored=localStorage.getItem(key);
    if(stored&&JSON.parse(stored).id===active.id)localStorage.removeItem(key);
    localStorage.setItem(key+'.receipt',active.id);
    setSaved(undefined);
    setVersion(value=>value+1);
    void refreshAccount();
  },[active,key,refreshAccount]);

  const pending=active?.state==='submitted'||!!saved||!!direct;
  const prepare=useCallback(async(request:Record<string,unknown>,signal?:AbortSignal)=>{
    if(!wallet)throw Error(t('Connect your wallet first.','请先连接钱包。'));
    if(localStorage.getItem(key)||localStorage.getItem(directKey))throw Error(t('Your last transaction is still confirming.','上一笔交易仍在确认中。'));
    return api<Review>({...request,owner:wallet.owner,joyWitnessBytes:wallet.joyWitnessBytes,session:session()},signal);
  },[wallet,key,directKey,t]);
  /** Give reserved funds back at once. Survives leaving the page. */
  const release=useCallback((id:string)=>{
    void fetch('/api/exchange',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'release',id})}).catch(()=>{});
  },[]);

  const exclusive=useCallback(async<T,>(work:()=>Promise<T>)=>{
    if(lock.current)throw Error(t('Finish the open wallet request first.','请先完成当前的钱包请求。'));
    lock.current=true;setNotice('');
    try{return await work();}finally{lock.current=false;setStage('');}
  },[t]);

  // Nothing has been saved or sent at this point, whatever the wallet says.
  const refused=useCallback((error:unknown):never=>{
    if(walletDeclined(error))throw Error('User rejected the request');
    if(error instanceof Error)throw error;
    const {message}=safeSigningError(error);
    throw Error(message==='Unknown signing error'?t('The wallet closed the request without approving it. Nothing was sent.','钱包未批准即关闭了请求，未发送任何交易。'):message);
  },[t]);

  const approve=useCallback((review:Review,done?:string)=>exclusive(async()=>{
    if(preparationOnly)throw Error(t('Trading is paused on this preview.','此预览站点暂停交易。'));
    if(!wallet)throw Error(t('Connect your wallet first.','请先连接钱包。'));
    setStage('checking');
    const status=await api<Status&{ready:boolean}>({action:'ready',id:review.id});
    if(status.state==='expired')throw new StaleReview(t('This quote expired. It has been refreshed, so check it and try again.','报价已过期并已刷新，请核对后再试。'));
    if(!status.ready)throw new StaleReview(t('The market just moved. Check the refreshed amounts and try again.','市场价格已变化，请核对更新后的金额再试。'));
    setStage('wallet');
    const checked=await signFundedOrderReview(wallet.signer,raw(review),{owner:wallet.owner,genesis,feeRate:BigInt(review.feeRate)}).catch(refused);
    const signed=methods.transactionFrom(checked);
    const approval:Saved={id:review.id,txHash:review.txHash,signed,done};
    if(done)outcomes.current.set(review.id,done);
    localStorage.setItem(key,JSON.stringify(approval));
    setSaved(approval);
    setActive({id:review.id,txHash:review.txHash,state:'submitted',message:''});
    setStage('submitting');
    const result=await deliver(approval).catch(async error=>{
      if(await neverSent(error,review.id)){forget(review.id);throw error;}
      setNotice(friendly(error,t));
      return undefined;
    });
    if(result)setActive(result);
  }),[exclusive,wallet,key,genesis,preparationOnly,refused,forget,deliver,t]);

  const retry=useCallback(()=>exclusive(async()=>{
    if(!saved)return;
    setStage('submitting');
    setActive(await deliver(saved).catch(async error=>{
      if(await neverSent(error,saved.id))forget(saved.id);
      throw error;
    }));
  }).catch(error=>setNotice(friendly(error,t))),[exclusive,saved,forget,deliver,t]);

  /** Build, sign and send through a CKB node, without this server. */
  const prepareDirect=useCallback((operation:Record<string,unknown>)=>exclusive(async()=>{
    if(!wallet)throw Error(t('Connect your wallet first.','请先连接钱包。'));
    if(pending)throw Error(t('Your last transaction is still confirming.','上一笔交易仍在确认中。'));
    setStage('checking');
    const rpc=chain.reader;
    await verifyExchangeManifest(chain.node,manifest);
    const {review:draft,feeRate,...details}=await prepareExchangeOperation(rpc,manifest,parseExchangeOperation(operation),
      {...wallet,walletBlocked:new Set(),collectorBlocked:new Set(),prove:custodyProof});
    return JSON.parse(JSON.stringify({...details,id:draft.tx.hash(),txHash:draft.tx.hash(),transaction:methods.transactionFrom(draft.tx),
      inputs:draft.inputs,walletIndex:draft.walletIndex,fee:draft.fee,feeRate},(_,value)=>typeof value==='bigint'?value.toString():value)) as Review;
  }),[exclusive,wallet,pending,chain,manifest,t]);

  const approveDirect=useCallback((review:Review,done?:string)=>exclusive(async()=>{
    if(preparationOnly)throw Error(t('Trading is paused on this preview.','此预览站点暂停交易。'));
    if(!wallet)throw Error(t('Connect your wallet first.','请先连接钱包。'));
    setStage('wallet');
    const original=wallet.signer,client=new ExchangeCkbClient(await reachableNode(nodes),manifest);
    const signer={client,type:original.type,signType:original.signType,
      getIdentity:()=>original.getIdentity(),isConnected:()=>original.isConnected(),getRecommendedAddressObj:()=>original.getRecommendedAddressObj(),
      prepareTransaction:(tx:ccc.Transaction)=>Promise.resolve(tx),signOnlyTransaction:(tx:ccc.Transaction)=>original.signOnlyTransaction(tx),
    } as unknown as ccc.Signer;
    const signed=methods.transactionFrom(await signFundedOrderReview(signer,raw(review),{owner:wallet.owner,genesis,feeRate:BigInt(review.feeRate)}).catch(refused));
    setStage('submitting');
    await verifyExchangeManifest(chain.node,manifest);
    await chain.node('estimate_cycles',[signed]);
    const attempt:Direct={txHash:review.txHash,signed,done};
    if(done)outcomes.current.set(review.txHash,done);
    localStorage.setItem(directKey,JSON.stringify(attempt));
    setDirect(attempt);
    // The approval is saved, so a lost connection here is retried by the watcher above.
    await sendSigned(chain.node,attempt.txHash,signed).catch(error=>setNotice(friendly(error,t)));
  }),[exclusive,wallet,nodes,chain,manifest,genesis,directKey,refused,preparationOnly,t]);

  const resendDirect=useCallback(()=>exclusive(async()=>{
    if(!direct)return;
    setStage('submitting');
    await sendSigned(chain.node,direct.txHash,direct.signed);
    setDirectPhase('confirming');
  }).catch(error=>setNotice(friendly(error,t))),[exclusive,direct,chain,t]);
  /** Offered only while no node has the transaction. The funds are still in place, so a new one can replace it. */
  const discardDirect=useCallback(()=>{localStorage.removeItem(directKey);setDirect(undefined);setNotice('');},[directKey]);

  return {account,wallet,walletError,active,saved,direct,pending,stage,version,notice,setNotice,preparationOnly:!!preparationOnly,directRpc,
    prepare,release,approve,retry,prepareDirect,approveDirect,resendDirect,discardDirect,directPhase,chain,nodes,outcome:active?outcomes.current.get(active.id):undefined,dismiss:useCallback(()=>setActive(undefined),[]),manifest};
}
export type Exchange=ReturnType<typeof useExchange>;
