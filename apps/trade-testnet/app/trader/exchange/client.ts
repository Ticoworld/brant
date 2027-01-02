"use client";

import {useCallback,useEffect,useRef,useState} from 'react';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {useLocale} from '../../i18n-provider';
import {formatTokenAmount} from '../../../lib/v2-engine/denomination';
import {safeSigningError} from '../../../lib/v2-engine/wallet-signing';
import type {ExchangeBook} from '../../../lib/v2-engine/exchange-manifest';
import type {ExchangeMarketView,readHoldings} from '../../../lib/v2-engine/exchange-view';
import type {BookLevel} from '../../../lib/v2-engine/exchange-route';
import type {ExchangeMarket} from '../../../lib/v2-engine/exchange-catalog';
import type {OrderCell} from '../../../lib/v2-engine/funded-orders';

export type Json<T>=T extends bigint?string:T extends readonly (infer U)[]?Json<U>[]:T extends object?{[K in keyof T]:Json<T[K]>}:T;
export type Point={txHash:string;index:string};
export type RawTx=ReturnType<typeof cccA.JsonRpcTransformers.transactionFrom>;
export type Holdings=Json<Awaited<ReturnType<typeof readHoldings>>>;
export type Position=Holdings['assets'][number]['positions'][number];
export type MarketSummary=Omit<Json<ExchangeMarketView>,'asks'|'bids'|'executions'|'market'>&{market:ExchangeMarket;askLevels:number;bidLevels:number;lastTradeAt?:string;error?:string};
export type Review={
  id:string;txHash:string;transaction:RawTx;inputs:(Omit<OrderCell,'capacity'>&{capacity:string})[];
  fee:string;feeRate:string;walletIndex:number;quantity?:string;gross?:string;occupied?:string;returned?:string;
  sponsoredCapacity?:string;deposited?:string;released?:string;collectorClaims?:string;
  fees:{total:string;platform:string;community:string};point?:Point;
  accounting?:{walletInput:string;walletOutput:string;occupiedBefore:string;occupied:string;returned:string};
};
export type Detail={action?:string;side?:'buy'|'sell';market?:string;quantity?:string;gross?:string;released?:string;deposited?:string;symbol?:string;name?:string};
export type Status={id:string;txHash:string;state:string;message:string;receipt?:string;createdAt?:number;settledAt?:number;detail?:Detail};

export async function api<T>(input:Record<string,unknown>,signal?:AbortSignal):Promise<T>{
  const response=await fetch('/api/exchange',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),cache:'no-store',signal});
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result)throw Error(result?.error||'Brant is temporarily unavailable. Try again shortly.');
  return result;
}
/** A direct connection to a node the trader runs, used only for independent recovery. */
export function nativeRpc(url:string){
  return async(method:string,params:unknown[]=[])=>{
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),cache:'no-store',redirect:'error'}).catch(()=>{throw Error('The local CKB node did not respond');});
    if(!response.ok)throw Error('The local CKB node did not respond');
    const result=await response.json();
    if(result.error)throw Error(result.error.message);
    return result.result;
  };
}

export const explorer=(hash:string)=>'https://pudge.explorer.nervos.org/transaction/'+hash;
export const brief=(hash:string)=>hash.length>24?`${hash.slice(0,10)}…${hash.slice(-8)}`:hash;
export const pointText=(point:Point)=>`${point.txHash}:${BigInt(point.index)}`;
export function parsePoint(value:string):Point{
  const [txHash,index='0',extra]=value.trim().split(':');
  if(extra!==undefined||!/^0x[0-9a-f]{64}$/.test(txHash)||!/^(?:0x[0-9a-f]+|[0-9]+)$/.test(index))throw Error('That reference is not valid. Copy the full transaction ID.');
  return {txHash,index:ccc.numToHex(BigInt(index))};
}
/** Group thousands and drop digits past the sixth decimal. Exact values stay in the review. */
export function amountText(raw:string|bigint,decimals=8,digits=6){
  const [whole,fraction='']=formatTokenAmount(BigInt(raw),decimals).split('.');
  const shown=fraction.slice(0,digits).replace(/0+$/,'');
  if(whole==='0'&&!shown&&BigInt(raw)>0n)return formatTokenAmount(BigInt(raw),decimals);
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')+(shown?'.'+shown:'');
}
export const ckbText=(raw:string|bigint,digits=6)=>amountText(raw,8,digits);

export function useText(){
  const {locale}=useLocale(),zh=locale==='zh-CN';
  const t=useCallback((en:string,cn:string)=>zh?cn:en,[zh]);
  return {t,zh,locale};
}

const messages:[RegExp,string,string][]=[
  [/spendable CKB|cannot fund|not enough|insufficient/i,'There is not enough spendable CKB in this wallet for this transaction.','此钱包的可用 CKB 不足以完成这笔交易。'],
  [/token(s)? (balance|funding)|enough tokens/i,'This wallet does not hold enough of the token.','此钱包的代币余额不足。'],
  [/price (has )?changed|order (changed|moved)|no longer live|was spent|input changed|Refresh the (quote|review|book|depth)|Refresh and try|just reserved/i,'The market just moved. The quote has been refreshed.','市场价格已变化，报价已更新。'],
  [/reject|denied|declin|cancel/i,'You declined the request in your wallet. Nothing was sent.','你已在钱包中拒绝，未发送任何交易。'],
  [/TransactionFailedToVerify|ValidationFailure|estimate_cycles/i,'CKB checked this transaction and rejected it, so it was not sent. Your funds were not used.','CKB 校验后拒绝了这笔交易，因此未发送，你的资金未被使用。'],
  [/No qualified CCC|account or CKB network changed/i,'This wallet or account is not supported. Use a Pudge testnet account.','不支持此钱包或账户，请使用 Pudge 测试网账户。'],
  [/Failed to fetch|NetworkError|timed out|did not respond in time/i,'Could not reach the network. Check your connection and try again.','无法连接网络，请检查后重试。'],
];
export function friendly(error:unknown,t:(en:string,cn:string)=>string){
  const text=error instanceof Error&&error.message?error.message:safeSigningError(error).message;
  const match=messages.find(([pattern])=>pattern.test(text));
  return match?t(match[1],match[2]):text;
}

const big=(level:Json<BookLevel>&{maker:string}):BookLevel&{maker:string}=>({...level,total:BigInt(level.total),remaining:BigInt(level.remaining),quote:BigInt(level.quote)});
export function reviveMarket(raw:Json<ExchangeMarketView>){
  const {curve}=raw;
  return {...raw,market:raw.market as unknown as ExchangeMarket,asks:raw.asks.map(big),bids:raw.bids.map(big),
    curve:curve&&{...curve,inventory:BigInt(curve.inventory),reserve:BigInt(curve.reserve),terms:{
      supply:BigInt(curve.terms.supply),linearReserve:BigInt(curve.terms.linearReserve),
      quadraticReserve:BigInt(curve.terms.quadraticReserve),capacityFloor:BigInt(curve.terms.capacityFloor)}}};
}
export type MarketView=ReturnType<typeof reviveMarket>;

/** Read on mount, whenever the key changes, and on an interval while the page is visible. */
export function usePolled<T>(read:((signal:AbortSignal,first:boolean)=>Promise<T>)|undefined,key:string,interval:number){
  const [state,setState]=useState<{key:string;data?:T;error:string;loading:boolean}>({key,error:'',loading:true});
  const reader=useRef(read);reader.current=read;
  const again=useRef<()=>void>(()=>{});
  const active=!!read;
  useEffect(()=>{
    setState(value=>value.key===key?value:{key,error:'',loading:true});
    if(!active)return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>|undefined,running=false,first=true;
    const run=async()=>{
      if(running)return;
      clearTimeout(timer);running=true;
      try{
        const data=await reader.current!(controller.signal,first);
        first=false;
        if(!controller.signal.aborted)setState({key,data,error:'',loading:false});
      }catch(error){
        if(!controller.signal.aborted)setState(value=>({...value,error:error instanceof Error?error.message:String(error),loading:false}));
      }finally{
        running=false;
        if(!controller.signal.aborted&&!document.hidden)timer=setTimeout(run,interval);
      }
    };
    const visible=()=>{if(!document.hidden)void run();};
    again.current=()=>{setState(value=>({...value,loading:!value.data}));void run();};
    void run();
    document.addEventListener('visibilitychange',visible);
    return()=>{controller.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',visible);};
  },[key,active,interval]);
  const current=state.key===key;
  return {data:current?state.data:undefined,error:current?state.error:'',loading:active&&(!current||state.loading),refresh:useCallback(()=>again.current(),[])};
}

export function useMarketView(id:string,version:number){
  return usePolled(async(signal,first)=>reviveMarket(await api<Json<ExchangeMarketView>>({action:'market',id,fresh:first&&version>0||undefined},signal)),id+':'+version,6_000);
}
export function useHoldings(owner:ccc.Script|undefined,version:number){
  return usePolled(owner&&((signal,first)=>api<Holdings>({action:'holdings',owner,fresh:first&&version>0||undefined},signal)),(owner?.hash()??'')+':'+version,15_000);
}
export const isVault=(book:ExchangeBook)=>book==='vault'||book==='vaultFee';
