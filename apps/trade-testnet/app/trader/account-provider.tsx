"use client";

import {createContext,useCallback,useContext,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useCcc,useSigner} from '@ckb-ccc/connector-react';
import {ccc} from '@ckb-ccc/core';
import {supportedLock,PUDGE_GENESIS,pudgeReadBatch,pudgeRpc,type RpcCell} from './rpc';
import {changeCapacity,isPinnedOmniLock} from '../../lib/v2-engine/isolated-omnilock';
import {deriveTradeFunding,PUDGE_TRADE_FEE} from '../../lib/v2-engine/market-capacity.ts';
import {PUDGE_GATE2_ANCHOR} from '../../lib/v2-engine/pudge-public-registry.ts';
import type {FundingHint} from '../../lib/v2-engine/multi-funding.ts';
import {assertWalletFundingAvailable} from '../../lib/v2-engine/wallet-pending.ts';
import {fundingReservations} from '../../lib/v2-engine/funding-reservations-client.ts';
import {isPudgeJoyIdMainKey} from '../../lib/v2-engine/pudge-joyid-candidate.ts';
import {isPudgeOmniLock} from '../../lib/v2-engine/pudge-omnilock';
import {jqtWritesEnabled} from '../../lib/v2-engine/jqt-wallet.ts';

type State='disconnected'|'connecting'|'connection-timeout'|'connection-rejected'|'checking'|'ready'|'wrong-network'|'unsupported'|'error';
type BalanceState='idle'|'refreshing'|'ready'|'indexer-lag'|'error';
type AccountValue={state:State;balanceState:BalanceState;address:string;owner:string;profile?:'isolated-omnilock'|'joyid-main'|'pudge-omnilock';totalCapacity:string;eligibleCapacity:string;availableToTrade:string;fundingHint?:FundingHint;hasFundingCell:boolean;error:string;connect:()=>void;refresh:(minimumHeight?:bigint)=>Promise<void>};
const emptyBalance={totalCapacity:'',eligibleCapacity:'',availableToTrade:'',hasFundingCell:false,fundingHint:undefined as FundingHint|undefined};
const AccountContext=createContext<AccountValue>({state:'disconnected',balanceState:'idle',address:'',owner:'',...emptyBalance,error:'',connect:()=>{},refresh:async()=>{}});
const RESERVED_OUTPOINT=`${PUDGE_GATE2_ANCHOR.txHash.toLowerCase()}:${BigInt(PUDGE_GATE2_ANCHOR.index)}`;
const REFRESH_MS=30_000;
const MAX_INDEXER_LAG=6n;
const RESTORE_MS=8_000;

// When a wallet announces a change, CCC drops its React connection at once and rebuilds it a moment later.
// The connector element keeps the old connection meanwhile, so the two can disagree.
type Connector=HTMLElement&{signer?:unknown;signersControllerInner?:{refresh:()=>Promise<void>}};
const connector=()=>document.querySelector('ccc-connector') as Connector|null;
function savedConnection(){
  try{return !!JSON.parse(localStorage.getItem('ccc-connection-info')??'{}').walletName;}catch{return false;}
}

async function checkWallet<T>(operation:Promise<T>,description:string):Promise<T>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([operation,new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(Error(`Wallet timed out while ${description}.`)),8000);
    })]);
  }finally{clearTimeout(timer);}
}

/** With Brant's server down there is nothing to reserve against, and the balance still shows. */
const reserved=(genesis:string,owner:string)=>fundingReservations(genesis,owner).catch(error=>{
  if(error instanceof TypeError||/HTTP (?:40[45]|50[234])/.test(String(error)))return new Set<string>();
  throw error;
});

async function readBalance(script:{codeHash:string;hashType:string;args:string},minimumHeight:bigint){
  const owner=ccc.Script.from(script as ccc.ScriptLike).hash();
  assertWalletFundingAvailable(localStorage,PUDGE_GENESIS,owner);
  const [reservations,nodeTip,indexerTip]=await Promise.all([reserved(PUDGE_GENESIS,owner),pudgeRpc<{number:string;hash:string}>('get_tip_header'),pudgeRpc<{block_number:string;block_hash:string}>('get_indexer_tip')]);
  const indexedHeight=BigInt(indexerTip.block_number),nodeHeight=BigInt(nodeTip.number);
  if(indexedHeight<minimumHeight||indexedHeight>nodeHeight||nodeHeight-indexedHeight>MAX_INDEXER_LAG)throw Error('Wallet balance index is catching up');
  const indexedHash=indexerTip.block_hash.toLowerCase();
  const lock={code_hash:script.codeHash,hash_type:script.hashType,args:script.args};
  const matchesLock=(value:RpcCell['output']['lock'])=>value?.code_hash.toLowerCase()===lock.code_hash.toLowerCase()&&value.hash_type===lock.hash_type&&value.args.toLowerCase()===lock.args.toLowerCase();
  let cursor:string|undefined,total=0n,pages=0;
  let candidate:RpcCell|undefined;
  const eligible:RpcCell[]=[];
  const seen=new Set<string>();
  for(;;){
    const params:unknown[]=[{script:lock,script_type:'lock',script_search_mode:'exact',with_data:true},'asc','0x64'];if(cursor)params.push(cursor);
    const page=await pudgeRpc<{objects:RpcCell[];last_cursor?:string}>('get_cells',params);
    if(!Array.isArray(page.objects))throw Error('Wallet balance response is invalid');
    for(const cell of page.objects){
      const point=`${cell.out_point.tx_hash.toLowerCase()}:${BigInt(cell.out_point.index)}`;
      if(seen.has(point)||!matchesLock(cell.output?.lock)||!/^0x[0-9a-f]+$/i.test(cell.output.capacity))throw Error('Wallet balance response is inconsistent');
      seen.add(point);
      const capacity=BigInt(cell.output.capacity);total+=capacity;
      if(!cell.output.type&&cell.output_data==='0x'&&point!==RESERVED_OUTPOINT&&!reservations.has(point))eligible.push(cell);
    }
    pages++;if(page.objects.length<100)break;if(!page.last_cursor||page.last_cursor===cursor||pages>=1000)throw Error('Wallet has too many Cells to verify in one refresh');cursor=page.last_cursor;
  }
  let eligibleCapacity=0n;
  for(let offset=0;offset<eligible.length;offset+=8){
    const batch=eligible.slice(offset,offset+8);
    const checked=await pudgeReadBatch(batch.map(cell=>({method:'get_live_cell',params:[cell.out_point,true]}))) as {status:string;cell?:{output:RpcCell['output'];data:{content:string}}}[];
    for(let i=0;i<batch.length;i++){
      const proposal=batch[i],live=checked[i];
      if(live?.status!=='live'||!live.cell||!matchesLock(live.cell.output.lock)||live.cell.output.type||live.cell.data.content!=='0x'||BigInt(live.cell.output.capacity)!==BigInt(proposal.output.capacity))throw Error('Wallet funding Cell changed during balance refresh');
      const capacity=BigInt(proposal.output.capacity);eligibleCapacity+=capacity;
      if(!candidate||BigInt(candidate.output.capacity)<capacity)candidate=proposal;
    }
  }
  const proposal=candidate;
  const [nodeAfter,indexerAfter,anchor]=await Promise.all([pudgeRpc<{number:string}>('get_tip_header'),pudgeRpc<{block_number:string;block_hash:string}>('get_indexer_tip'),pudgeRpc<string|null>('get_block_hash',[indexerTip.block_number])]);
  const nodeHeightAfter=BigInt(nodeAfter.number);
  if(anchor?.toLowerCase()!==indexedHash||nodeHeightAfter<indexedHeight||nodeHeightAfter-indexedHeight>MAX_INDEXER_LAG)throw Error('Wallet balance index is catching up');
  const indexedHeightAfter=BigInt(indexerAfter.block_number);
  if(indexedHeightAfter<indexedHeight||indexedHeightAfter>nodeHeightAfter||(pages>1&&indexedHeightAfter!==indexedHeight)||
    (indexedHeightAfter===indexedHeight&&indexerAfter.block_hash.toLowerCase()!==indexedHash))throw Error('Wallet balance index changed during refresh');
  assertWalletFundingAvailable(localStorage,PUDGE_GENESIS,owner);
  const afterReservations=await reserved(PUDGE_GENESIS,owner);
  if(eligible.some(cell=>afterReservations.has(`${cell.out_point.tx_hash.toLowerCase()}:${BigInt(cell.out_point.index)}`)))throw Error('Funding reservations changed during balance refresh');
  const funding=deriveTradeFunding(proposal?BigInt(proposal.output.capacity):0n,changeCapacity(script as ccc.ScriptLike),PUDGE_TRADE_FEE);
  return {totalCapacity:total.toString(),eligibleCapacity:eligibleCapacity.toString(),availableToTrade:funding.availableToTrade.toString(),hasFundingCell:funding.hasFundingCell,fundingHint:proposal?{txHash:proposal.out_point.tx_hash,index:proposal.out_point.index,owner:ccc.Script.from(script as ccc.ScriptLike).hash(),genesis:PUDGE_GENESIS}:undefined};
}

export default function AccountProvider({children}:{children:React.ReactNode}){
  const signer=useSigner(),{client,isOpen,open}=useCcc();
  const [identity,setIdentity]=useState<Pick<AccountValue,'state'|'address'|'owner'|'profile'|'error'>>({state:'checking',address:'',owner:'',error:''});
  const [balance,setBalance]=useState({...emptyBalance,state:'idle' as BalanceState,error:''});
  const requestRefresh=useRef<(minimumHeight?:bigint)=>Promise<void>>(async()=>{});
  const inFlight=useRef<Promise<void>|undefined>(undefined);
  const connectionTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const requested=useRef(false),opened=useRef(false);
  const finishConnection=useCallback(()=>{
    requested.current=false;
    opened.current=false;
    clearTimeout(connectionTimer.current);
  },[]);
  const refresh=useCallback((minimumHeight?:bigint)=>requestRefresh.current(minimumHeight),[]);
  /** The connector still holds a wallet that React lost. Rebuild the connection instead of asking the user again. */
  const restore=useCallback(()=>{
    const element=connector();
    if(!element?.signer||!element.signersControllerInner)return false;
    finishConnection();
    setIdentity({state:'checking',address:'',owner:'',error:''});
    connectionTimer.current=setTimeout(()=>setIdentity({state:'connection-timeout',address:'',owner:'',error:''}),RESTORE_MS);
    void element.signersControllerInner.refresh().catch(()=>{});
    return true;
  },[finishConnection]);
  const connect=useCallback(()=>{
    if(signer){open();return;}
    if(!requested.current&&!isOpen&&restore())return;
    if(requested.current||isOpen)return;
    requested.current=true;
    setIdentity({state:'connecting',address:'',owner:'',error:''});
    try{
      open();
      connectionTimer.current=setTimeout(()=>{
        finishConnection();
        setIdentity({state:'connection-timeout',address:'',owner:'',error:''});
      },REFRESH_MS);
    }catch{
      finishConnection();
      setIdentity({state:'connection-rejected',address:'',owner:'',error:''});
    }
  },[signer,isOpen,open,finishConnection,restore]);
  useEffect(()=>{
    if(!requested.current)return;
    if(isOpen){opened.current=true;return;}
    if(opened.current&&!signer){
      if(restore())return;
      finishConnection();
      setIdentity({state:'connection-rejected',address:'',owner:'',error:''});
    }
  },[isOpen,signer,finishConnection,restore]);
  useEffect(()=>()=>clearTimeout(connectionTimer.current),[]);

  useLayoutEffect(()=>{
    let current=true,lastFinished=0,queued:Promise<void>|undefined;
    let timer:ReturnType<typeof setTimeout>|undefined;
    let verifiedOwner='',minimumHeight=0n,retryDelay=2000,walletMisses=0;
    let retryNeeded=false;
    setBalance({...emptyBalance,state:'idle',error:''});
    if(!signer){
      requestRefresh.current=async()=>{};
      if(requested.current)return;
      const restoring=savedConnection();
      setIdentity({state:restoring?'checking':'disconnected',address:'',owner:'',error:''});
      if(!restoring)return;
      // CCC looks for the saved wallet once per page. A wallet that was busy or locked then needs another look.
      const again=()=>{if(!requested.current&&!document.hidden)void connector()?.signersControllerInner?.refresh().catch(()=>{});};
      const retries=[2_500,5_500].map(delay=>setTimeout(again,delay));
      timer=setTimeout(()=>{if(!requested.current)setIdentity({state:'disconnected',address:'',owner:'',error:''});},RESTORE_MS);
      window.addEventListener('focus',again);
      return()=>{retries.forEach(clearTimeout);clearTimeout(timer);window.removeEventListener('focus',again);};
    }
    finishConnection();
    setIdentity({state:'checking',address:'',owner:'',error:''});
    const update=async(manual:boolean)=>{
      if(!current||(!manual&&document.hidden))return;
      let identityVerified=false,readOwner='';
      setBalance(previous=>({...previous,state:'refreshing',error:''}));
      try{
        if(!await checkWallet(signer.isConnected(),'checking the connection')){
          if(current)setIdentity({state:'disconnected',address:'',owner:'',error:''});
          verifiedOwner='';
          if(current)setBalance({...emptyBalance,state:'idle',error:''});
          return;
        }
        const account=await checkWallet(signer.getRecommendedAddressObj(),'reading the account');
        readOwner=account.script.hash();
        const [genesis,rpcGenesis]=await Promise.all([
          checkWallet(signer.client.getHeaderByNumber(0),'checking the network'),pudgeRpc<string>('get_block_hash',['0x0']),
        ]);
        if(!current)return;
        const script=account.script,owner=script.hash(),address=account.toString();
        const joy=jqtWritesEnabled&&signer.signType===ccc.SignerSignType.JoyId&&isPudgeJoyIdMainKey(script);
        const omni=jqtWritesEnabled&&signer.signType===ccc.SignerSignType.EvmPersonal&&signer.type===ccc.SignerType.EVM&&isPudgeOmniLock(script);
        const state=genesis?.hash?.toLowerCase()!==PUDGE_GENESIS||rpcGenesis?.toLowerCase()!==PUDGE_GENESIS
          ?'wrong-network':supportedLock(script)||joy||omni?'ready':'unsupported';
        if(verifiedOwner!==owner)setBalance({...emptyBalance,state:'refreshing',error:''});
        verifiedOwner=state==='ready'?owner:'';
        setIdentity({state,address,owner:verifiedOwner,error:'',profile:state==='ready'?(joy?'joyid-main':omni?'pudge-omnilock':isPinnedOmniLock(script)?'isolated-omnilock':undefined):undefined});
        if(state!=='ready'){
          setBalance({...emptyBalance,state:'idle',error:''});
          return;
        }
        identityVerified=true;walletMisses=0;
        const result=await readBalance(script,minimumHeight);
        if(!current)return;
        const connected=await checkWallet(signer.isConnected(),'rechecking the connection');
        const latest=connected?await checkWallet(signer.getRecommendedAddressObj(),'rechecking the account'):undefined;
        if(!current)return;
        if(!latest||latest.script.hash()!==owner){
          verifiedOwner='';
          setIdentity({state:connected?'checking':'disconnected',address:'',owner:'',error:''});
          setBalance({...emptyBalance,state:'idle',error:''});
          retryNeeded=connected;
          return;
        }
        retryNeeded=false;retryDelay=2000;
        setBalance({...result,state:'ready',error:''});
      }catch(cause){
        if(!current)return;
        const error=cause instanceof Error?cause.message:'Wallet verification failed';
        retryNeeded=true;
        if(!identityVerified){
          // One missed answer does not disconnect a verified wallet. Every signature checks the account and network again.
          const sameWallet=readOwner?readOwner===verifiedOwner:++walletMisses<2;
          if(verifiedOwner&&sameWallet){
            setBalance(previous=>({...previous,state:'error',error:'Your balance could not be refreshed. Trying again.'}));
            return;
          }
          walletMisses=0;verifiedOwner='';
          setIdentity({state:'error',address:'',owner:'',error});
          setBalance({...emptyBalance,state:'error',error});
          return;
        }
        setBalance(previous=>({...previous,state:/index/i.test(error)?'indexer-lag':'error',error}));
      }
    };
    const run=(height=0n,manual=false):Promise<void>=>{
      if(height>minimumHeight){
        minimumHeight=height;
        if(queued)return queued.then(()=>current?run():undefined);
      }
      if(document.hidden&&!manual)return Promise.resolve();
      if(queued)return queued;
      clearTimeout(timer);
      const previous=inFlight.current;
      const pending=Promise.resolve(previous).then(()=>update(manual)).finally(()=>{
        lastFinished=Date.now();
        if(inFlight.current===pending)inFlight.current=undefined;
        queued=undefined;
        if(current&&!document.hidden)timer=setTimeout(run,retryNeeded?retryDelay:REFRESH_MS);
        if(retryNeeded)retryDelay=Math.min(retryDelay*2,REFRESH_MS);
      });
      queued=pending;
      inFlight.current=pending;
      return pending;
    };
    requestRefresh.current=height=>run(height,true);
    const refreshIfStale=()=>{
      clearTimeout(timer);
      if(document.hidden||queued)return;
      const remaining=REFRESH_MS-(Date.now()-lastFinished);
      if(remaining<=0)void run();
      else timer=setTimeout(run,remaining);
    };
    void run();
    document.addEventListener('visibilitychange',refreshIfStale);
    return ()=>{
      current=false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',refreshIfStale);
    };
  },[signer,client,finishConnection]);
  const value=useMemo(()=>({
    ...identity,availableToTrade:balance.availableToTrade,eligibleCapacity:balance.eligibleCapacity,totalCapacity:balance.totalCapacity,
    fundingHint:balance.state==='error'||balance.state==='indexer-lag'?undefined:balance.fundingHint,
    hasFundingCell:balance.hasFundingCell,balanceState:balance.state,error:identity.error||balance.error,connect,refresh,
  }),[identity,balance,connect,refresh]);
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(){return useContext(AccountContext);}
