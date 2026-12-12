"use client";

import {useEffect,useMemo,useRef,useState} from 'react';
import {useAccount} from './account-provider';
import {useLocale} from '../i18n-provider';
import {quote} from '../../lib/v2-engine/curve.ts';
import {maximumWholeTokens} from './trade-budget';
import {copy} from './copy';
import TokenInput from './TokenInput';
import SwapInfoBoard from './SwapInfoBoard';
import type {MarketData,Side} from './types';
import {formatCkb,parseCkb} from './rpc';
import {PUDGE_TRADE_CHANGE_CAPACITY,PUDGE_TRADE_FEE} from '../../lib/v2-engine/market-capacity.ts';

const FEE=PUDGE_TRADE_FEE;

export default function SwapPanel({market,tokenBalance,tokenBalanceState,ckbBalance,ckbCurrent=true,hasFundingCell,walletReady,walletState,pending,busy,readiness,tradeError,onDismissTradeError,executionStatus,onTrade,onPrepare,quoteStatus,tradeStatus,onQuoteChange,onSideChange,onRefreshTokenBalance,className=''}:{market:MarketData;tokenBalance:bigint|null;tokenBalanceState:'idle'|'loading'|'ready'|'unavailable';ckbBalance:bigint|null;ckbCurrent?:boolean;hasFundingCell:boolean;walletReady:boolean;walletState:string;pending:boolean;busy:boolean;readiness?:string;tradeError?:string;onDismissTradeError?:()=>void;executionStatus?:React.ReactNode;onTrade:(side:Side,quantity:bigint,amount:bigint)=>Promise<void>;tradeStatus?:string;quoteStatus?:(side:Side,quantity:bigint,amount:bigint)=>string;onPrepare?:(side:Side,quantity:bigint,amount:bigint)=>void;onQuoteChange?:(price:number|null,side:Side)=>void;onSideChange?:(side:Side)=>void;onRefreshTokenBalance:()=>void;className?:string}){
  const account=useAccount();
  const {locale}=useLocale();const [side,setSide]=useState<Side>('buy'),[budget,setBudget]=useState(''),[quantityText,setQuantityText]=useState('');
  const curve={base:BigInt(market.curve.base),step:BigInt(market.curve.step),supply:BigInt(market.curve.supply),inventory:BigInt(market.inventory)};
  const quoteState=useMemo(()=>{
    try{
      let quantity=0n,amount=0n,invalid=false,tooSmall=false;
      if(side==='buy'){const input=parseCkb(budget);if(input>0n){quantity=maximumWholeTokens(market,input);if(quantity>0n)amount=quote(curve,'buy',quantity);else tooSmall=true;}}
      else{if(!/^[0-9]+$/.test(quantityText))return {quantity,amount,invalid:quantityText!=='',tooSmall:false,impactBps:null as number|null,projectedPrice:null as number|null};quantity=BigInt(quantityText);if(quantity===0n)return {quantity,amount,invalid:false,tooSmall:false,impactBps:null as number|null,projectedPrice:null as number|null};amount=quote(curve,'sell',quantity);}
      if(quantity===0n)return {quantity,amount,invalid,tooSmall,impactBps:null as number|null,projectedPrice:null as number|null};
      const marginal=quote(curve,side,1n),denominator=marginal*quantity,difference=side==='buy'?amount-denominator:denominator-amount;
      const impactBps=denominator===0n?0:Number(difference*10_000n/denominator);
      return {quantity,amount,invalid:false,tooSmall:false,impactBps,projectedPrice:Number(amount)/100_000_000/Number(quantity)};
    }catch{return {quantity:0n,amount:0n,invalid:side==='sell'?quantityText!=='':budget!=='',tooSmall:false,impactBps:null as number|null,projectedPrice:null as number|null};}
  },[budget,curve.base,curve.inventory,curve.step,curve.supply,market,quantityText,side,tokenBalance]);
  useEffect(()=>onQuoteChange?.(quoteState.projectedPrice,side),[onQuoteChange,quoteState.projectedPrice,side]);
  const ckbAvailable=ckbBalance===null?`— CKB`: `${formatCkb(ckbBalance,4)} CKB`;
  const tokenAvailable=tokenBalance===null?'—':tokenBalance.toString();
  const sideChange=(next:Side)=>{onDismissTradeError?.();setSide(next);setBudget('');setQuantityText('');onSideChange?.(next);};
  const reset=()=>{setBudget('');setQuantityText('');};
  const sellPresets=[25,50,75,100].map(percent=>{const value=tokenBalance?((tokenBalance*BigInt(percent))/100n).toString():'0';return {label:`${percent}% · ${value} ${market.token.symbol}`,value,disabled:value==='0'};});
  const budgetActions=['20','50','100','250'].map(value=>({label:`${value} CKB`,value}));
  const sellBalanceMissing=side==='sell'&&(tokenBalanceState!=='ready'||tokenBalance===null);
  const sellBalanceInsufficient=side==='sell'&&tokenBalance!==null&&quoteState.quantity>tokenBalance;
  const ckbUnavailable=walletReady&&ckbBalance===null;
  const ckbInsufficient=walletReady&&ckbCurrent&&ckbBalance!==null&&quoteState.quantity>0n&&!quoteState.invalid&&(side==='buy'?quoteState.amount>ckbBalance:!hasFundingCell);
  const disabled=busy||walletState==='checking'||(walletReady&&(pending||(!!readiness&&readiness!=='ready')||quoteState.quantity===0n||quoteState.invalid||sellBalanceMissing||sellBalanceInsufficient||ckbInsufficient));
  const prepare=useRef(onPrepare);
  const reviewStatus=quoteStatus?.(side,quoteState.quantity,quoteState.amount);
  prepare.current=onPrepare;
  useEffect(()=>{
    if(disabled||!walletReady)return;
    const timer=setTimeout(()=>prepare.current?.(side,quoteState.quantity,quoteState.amount),300);
    return()=>clearTimeout(timer);
  },[disabled,walletReady,side,quoteState.quantity,quoteState.amount,market.identity,market.custodyRoot,account.owner]);
  const action=!walletReady?(walletState==='checking'?copy(locale,'walletChecking'):walletState==='connecting'?copy(locale,'connecting'):copy(locale,'connect')):side==='buy'?copy(locale,'buyAction'):sellBalanceMissing?(['idle','loading'].includes(tokenBalanceState)?copy(locale,'checkingHoldings'):copy(locale,'holdingsUnavailable')):sellBalanceInsufficient?copy(locale,'insufficientTokens'):copy(locale,'sellAction');
  const inputValue=side==='buy'?budget:quantityText;
  const outputValue=side==='buy'?quoteState.quantity.toString():formatCkb(quoteState.amount);
  const inputUnit=side==='buy'?'CKB':market.token.symbol,outputUnit=side==='buy'?market.token.symbol:'CKB';
  const inputBalance=side==='buy'?(!ckbCurrent&&ckbBalance!==null?`${ckbAvailable} · ${locale==='zh-CN'?'上次验证':'Last verified'}`:ckbAvailable):`${tokenAvailable} ${market.token.symbol}`;
  const inputActions=side==='buy'?budgetActions:sellPresets;
  const changeCapacity=account.profile==='isolated-omnilock'?PUDGE_TRADE_CHANGE_CAPACITY+200_000_000n:PUDGE_TRADE_CHANGE_CAPACITY;
  const capacityRequired=(side==='buy'?quoteState.amount:0n)+changeCapacity+FEE;
  const totalRequired=side==='buy'?quoteState.amount+FEE:(quoteState.amount>FEE?quoteState.amount-FEE:0n);
  return <aside className={`min-w-0 rounded-[5px] border border-[var(--hover)] bg-[var(--surface)] p-4 sm:p-5 ${className}`}>
    {account.profile==='isolated-omnilock'&&<p className="mb-4 break-all text-xs text-[var(--ink-2)]">
      Isolated MetaMask OmniLock (data1). Fund this address only on the isolated CKB chain. Standard CCC MetaMask uses a different CKB address. <strong>{account.address}</strong>
    </p>}
    <div aria-label={locale==='zh-CN'?'交易方向':'Trade direction'} className="mb-5 grid grid-cols-2 gap-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg)] p-1">
      {(['buy','sell'] as const).map(value=><button key={value} type="button" aria-pressed={side===value} onClick={()=>sideChange(value)} className={`min-h-9 rounded-[3px] text-[12px] font-semibold transition-colors ${side===value?(value==='buy'?'bg-[var(--buy)] text-[var(--on-buy)]':'bg-[var(--sell)] text-[var(--on-sell)]'):'text-[var(--ink-2)] hover:bg-[var(--raised)]'}`}>{copy(locale,value)}</button>)}
    </div>
    <div className="mb-2 flex items-center justify-between gap-3"><h2 className="m-0 text-[13px] font-semibold text-[var(--ink)]">{copy(locale,'trade')}</h2><span className="text-[10px] text-[var(--muted)]">{market.pair}</span></div>
    <div className="mb-4 flex flex-col gap-2">
      <TokenInput id={side==='buy'?'swap-budget':'swap-quantity'} label={copy(locale,'pay')} value={inputValue} unit={inputUnit} balance={inputBalance} inputMode="decimal" onChange={value=>{onDismissTradeError?.();if(side==='buy')setBudget(value);else setQuantityText(value);}} actions={inputActions}/>
      <div aria-hidden="true" className="relative z-10 -my-5 mx-auto grid size-9 place-items-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[17px] text-[var(--ink-2)]">{side==='buy'?'↓':'↑'}</div>
      <TokenInput id="swap-estimate" label={copy(locale,'receive')} value={outputValue} unit={outputUnit} readOnly onChange={()=>{}}/>
    </div>
    <SwapInfoBoard locale={locale} side={side} impactBps={quoteState.impactBps} fee={FEE} price={side==='buy'?market.buyOneShannons:market.sellOneShannons} capacity={capacityRequired} quoteAmount={quoteState.amount} totalRequired={totalRequired} availableToTrade={ckbBalance} tokenQuantity={quoteState.quantity} symbol={market.token.symbol}/>
    {side==='sell'&&tokenBalanceState==='loading'&&<p role="status" aria-live="polite" className="mb-0 mt-3 text-[11px] text-[var(--ink-2)]">{copy(locale,'checkingHoldings')}</p>}
    {side==='sell'&&tokenBalanceState==='unavailable'&&<div role="alert" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--warn)]"><span>{copy(locale,'holdingsUnavailable')}</span><button type="button" onClick={onRefreshTokenBalance} className="min-h-8 rounded-[3px] border border-[var(--warn-line)] px-3 text-[11px] text-[var(--warn)] hover:bg-[var(--warn-soft)]">{copy(locale,'retry')}</button></div>}
    {quoteState.invalid&&<p role="alert" className="mb-0 mt-3 text-[11px] text-[var(--sell)]">{copy(locale,side==='sell'?'fractionalToken':'invalidBudget')}</p>}
    {quoteState.tooSmall&&<p role="status" className="mb-0 mt-3 text-[11px] text-[var(--warn)]">{copy(locale,'budgetTooSmall')}</p>}
    {ckbInsufficient&&quoteState.quantity>0n&&<p role="alert" className="mb-0 mt-3 text-[11px] text-[var(--sell)]">{copy(locale,'insufficientCkb')}</p>}
    {ckbUnavailable&&quoteState.quantity>0n&&<p role="status" className="mb-0 mt-3 text-[11px] text-[var(--ink-2)]">{copy(locale,'balanceUnavailable')}</p>}
    {tradeError&&<div role="alert" className="mt-3 flex items-center justify-between gap-2 break-words text-[11px] text-[var(--sell)]"><span>{tradeError}</span>{onDismissTradeError&&<button type="button" onClick={onDismissTradeError}>{locale==='zh-CN'?'关闭':'Dismiss'}</button>}</div>}
    {walletReady&&readiness&&readiness!=='ready'&&<p role="status" className="mb-0 mt-3 text-[11px] text-[var(--ink-2)]">{readiness==='unavailable'?'Trading state unavailable. Brant will retry.':'Synchronizing trading state'}</p>}
    {!disabled&&walletReady&&reviewStatus==='updating'&&<p role="status" className="mt-2 text-xs text-[var(--ink-2)]">Preparing quote…</p>}
    {!disabled&&walletReady&&reviewStatus==='unavailable'&&<p role="status" className="mt-2 text-xs text-[var(--ink-2)]">Quote unavailable. Select {action} to retry.</p>}
    <button type="button" disabled={disabled||walletReady&&reviewStatus==='updating'} aria-busy={busy||walletState==='connecting'||walletState==='checking'} onClick={()=>walletReady?void onTrade(side,quoteState.quantity,quoteState.amount):account.connect()} className={`mt-4 min-h-12 w-full rounded-[4px] text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${side==='buy'?'bg-[var(--buy)] text-[var(--on-buy)] hover:bg-[var(--buy)]':'bg-[var(--sell)] text-[var(--on-sell)] hover:bg-[var(--sell)]'}`}>
      {action}
    </button>
    {busy&&<p role="status" className="mt-2 text-xs text-[var(--ink-2)]">{tradeStatus==='awaiting-wallet'?(account.profile==='isolated-omnilock'?'Approve in MetaMask':copy(locale,'walletApproval')):tradeStatus==='broadcasting'?'Submitting trade…':'Preparing trade…'}</p>}
    {executionStatus}
    <p className="mb-0 mt-3 text-[10px] leading-5 text-[var(--faint)]">{market.token.metadata==='off-chain-testnet-registry'?copy(locale,'registryDescription'):market.token.description||copy(locale,'metadataUnavailable')}</p>
  </aside>;
}
