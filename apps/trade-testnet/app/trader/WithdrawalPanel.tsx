"use client";

import {useCallback,useEffect,useRef,useState} from 'react';
import {useSigner} from '@ckb-ccc/connector-react';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {safeSigningError,waitForSubmission} from '../../lib/v2-engine/wallet-signing';
import {toast} from 'sonner';
import {prepareWithdrawal} from '../../lib/v2-engine/withdrawal-review.ts';
import {verifyInitializationSignature} from '../../lib/v2-engine/initialization-signature.ts';
import {jqtMarket,pudgeJoyIdCandidateCodes} from '../../lib/v2-engine/pudge-joyid-candidate-codes.ts';
import {jqtWallet,jqtWritesEnabled,signJqtReview} from '../../lib/v2-engine/jqt-wallet.ts';
import {pudgeOmniCode} from '../../lib/v2-engine/pudge-omnilock';
import {pudgeJoyIdCodeHash} from '../../lib/v2-engine/pudge-joyid-candidate.ts';
import {changeCapacity} from '../../lib/v2-engine/isolated-omnilock.ts';
import {PUDGE_TRADE_FEE} from '../../lib/v2-engine/market-capacity.ts';
import type {MarketData} from './types';
import {formatCkb,pudgeRpc} from './rpc';
import {formatTokenAmount,parseTokenAmount} from '../../lib/v2-engine/denomination';
import {assertWalletFundingAvailable} from '../../lib/v2-engine/wallet-pending.ts';
import {fundingReservations,assertInputsFree} from '../../lib/v2-engine/funding-reservations-client.ts';
import {retireSuperseded,supersededBy} from '../../lib/v2-engine/superseded-attempt.ts';
import {useAccount} from './account-provider';
import {useLocale} from '../i18n-provider';
import {copy} from './copy';

const JOURNAL='roveko-pudge-withdrawal-v1';
type Review=Awaited<ReturnType<typeof prepareWithdrawal>>&{inputs:[any,any,any];internalAfter:bigint;externalAfter:bigint;destination:string};
type Attempt={market?:string;version:1;genesis:string;owner:string;txHash:string;quantity:string;transaction:unknown};
const clone=(tx:ccc.Transaction)=>ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(cccA.JsonRpcTransformers.transactionFrom(tx)));
const key=(genesis:string,owner:string,market?:string)=>`${JOURNAL}:${genesis.toLowerCase()}:${owner.toLowerCase()}${market?':'+market.toLowerCase():''}`;

export default function WithdrawalPanel({market,owner,balance,balanceReady,onConfirmed}:{market:MarketData;owner:string;balance:bigint;balanceReady:boolean;onConfirmed:()=>Promise<void>}){
  const signer=useSigner(),account=useAccount(),{locale}=useLocale();
  const jqt=market.id===jqtMarket;
  const walletAvailable=jqt?jqtWritesEnabled:account.profile!=='joyid-main';
  const [quantity,setQuantity]=useState(''),[review,setReview]=useState<Review|null>(null),[attemptRaw,setAttemptRaw]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const active=useRef(signer),working=useRef(false),onConfirmedRef=useRef(onConfirmed);active.current=signer;onConfirmedRef.current=onConfirmed;
  useEffect(()=>{active.current=signer;return()=>{active.current=undefined;};},[signer]);
  const journalKey=owner?key(market.genesis,owner,market.id==='pudge-xudt'?undefined:market.identity):'';
  const [stage,setStage]=useState('Checking submission');
  const [receipt,setReceipt]=useState<{key:string;hash:string}|null>(null);
  const tracking=useRef(false);
  const label=(en:string,zh:string)=>locale==='zh-CN'?zh:en;
  const approveInWallet=label('Approve in wallet','在钱包中批准');

  const reconcile=useCallback(async(silent=false)=>{
    if(!journalKey||tracking.current)return;
    const raw=localStorage.getItem(journalKey);if(!raw){setAttemptRaw('');return;}
    setAttemptRaw(raw);
    tracking.current=true;
    try{
      const record=JSON.parse(raw) as Attempt;
      if((record.market&&record.market.toLowerCase()!==market.identity.toLowerCase())||record.version!==1||record.genesis.toLowerCase()!==market.genesis.toLowerCase()||record.owner.toLowerCase()!==owner.toLowerCase()||!/^0x[0-9a-f]{64}$/i.test(record.txHash))throw Error('Withdrawal record identity mismatch');
      const row=await pudgeRpc<any>('get_transaction',[record.txHash]);
      if(localStorage.getItem(journalKey)!==raw)return;
      if(['pending','proposed','committed'].includes(row?.tx_status?.status))setStage('Confirming');
      if(row?.tx_status?.status==='rejected'){
        localStorage.removeItem(journalKey);setAttemptRaw('');setMessage(label('Withdrawal was rejected. Prepare a new review before retrying.','提取交易已被拒绝。重试前请重新准备审查。'));return;
      }
      if(!['pending','proposed','committed'].includes(row?.tx_status?.status)){
        if(await supersededBy(record)){
          if(!retireSuperseded(localStorage,journalKey,raw))return;
          setAttemptRaw('');setReview(null);setMessage(label('Another transaction settled first, so this withdrawal did not happen and spent nothing. Prepare a new one.','另一笔交易先成交，此次提取未执行，未花费任何 CKB。请重新准备。'));return;
        }
        setStage('Submission status unknown');
        setMessage(label('Check this transaction before trying again.','重试前请核对此交易。'));
        return;
      }
      if(row?.tx_status?.status!=='committed'||!row.tx_status.block_hash||!row.transaction)return;
      const tx=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(row.transaction));
      if(tx.hash().toLowerCase()!==record.txHash.toLowerCase()||tx.inputs.length!==3||tx.outputs.length!==4||tx.witnesses.length!==4)throw Error('Confirmed withdrawal differs from its review');
      const expected=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(record.transaction as never));
      if(expected.hash().toLowerCase()!==record.txHash.toLowerCase()||tx.witnesses.some((w,index)=>w!==expected.witnesses[index])||tx.outputs.some((output,index)=>output.capacity!==expected.outputs[index].capacity||output.lock.hash()!==expected.outputs[index].lock.hash()||output.type?.hash()!==expected.outputs[index].type?.hash())||tx.outputsData.some((data,index)=>data.toLowerCase()!==expected.outputsData[index].toLowerCase())||tx.witnesses[3].toLowerCase()!==expected.witnesses[3].toLowerCase())throw Error('Confirmed withdrawal terms differ from the reviewed transaction');
      const token=ccc.Script.from(market.manifest.scripts.token).hash().toLowerCase(),destination=tx.outputs[2];
      if(destination.lock.hash().toLowerCase()!==owner.toLowerCase()||destination.type?.hash().toLowerCase()!==token||tx.outputsData[2].toLowerCase()!==`0x${BigInt(record.quantity).toString(16).padStart(32,'0').match(/../g)!.reverse().join('')}`.toLowerCase())throw Error('Confirmed xUDT withdrawal output mismatch');
      const header=await pudgeRpc<any>('get_header',[row.tx_status.block_hash]);
      if(header?.hash?.toLowerCase()!==row.tx_status.block_hash.toLowerCase()||!header.number||(await pudgeRpc<string>('get_block_hash',[header.number])).toLowerCase()!==row.tx_status.block_hash.toLowerCase())throw Error('Withdrawal block is not canonical');
      if(localStorage.getItem(journalKey)!==raw)throw Error('Withdrawal record changed during reconciliation');
      localStorage.setItem(journalKey+':settled',JSON.stringify({raw}));
      localStorage.setItem(journalKey+':confirmed',record.txHash);
      localStorage.removeItem(journalKey);setAttemptRaw('');setReceipt({key:journalKey,hash:record.txHash});setReview(null);setMessage(label(`External ${market.token.symbol} withdrawal confirmed.`,`${market.token.symbol} 外部提取已确认。`));
      if(!silent)toast.success(label('Withdrawal confirmed','提取已确认'),{description:record.txHash});
      void onConfirmedRef.current().catch(()=>setMessage(label('Withdrawal confirmed. Refresh Portfolio to update balances.','提取已确认。请刷新投资组合以更新余额。')));
    }catch(error){
      setStage('Checking withdrawal status');
      if(!silent)setMessage(error instanceof Error?error.message:label('Withdrawal is still awaiting confirmation.','提取仍在等待确认。'));
    }finally{tracking.current=false;}
  },[journalKey,market.genesis,market.token.typeHash,market.token.symbol,owner,locale]);

  useEffect(()=>{
    if(!journalKey||tracking.current)return;
    const raw=localStorage.getItem(journalKey);setAttemptRaw(raw||'');
    if(raw)void reconcile(true);
    else if(localStorage.getItem(journalKey+':confirmed'))setMessage(label('Withdrawal confirmed','提取已确认'));
  },[journalKey,reconcile]);
  useEffect(()=>{if(!attemptRaw)return;const timer=window.setInterval(()=>void reconcile(true),8000);return()=>window.clearInterval(timer);},[attemptRaw,reconcile]);

  const prepare=async()=>{
    const rawQuantity=parseTokenAmount(quantity,market.token.decimals??0);
    if(rawQuantity<=0n||rawQuantity>balance)throw Error('Enter an available token amount');
    const current=active.current;if(!current||!await current.isConnected()||account.state!=='ready'||account.owner.toLowerCase()!==owner.toLowerCase())throw Error('Connect and verify the Pudge wallet');
    const [walletGenesis,rpcGenesis]=await Promise.all([current.client.getHeaderByNumber(0),pudgeRpc<string>('get_block_hash',['0x0'])]);
    if(walletGenesis?.hash?.toLowerCase()!==market.genesis.toLowerCase()||rpcGenesis.toLowerCase()!==market.genesis.toLowerCase())throw Error('Wallet network changed');
    const destination=await current.getRecommendedAddressObj();
    const started=performance.now();
    if(jqt)await jqtWallet(current,destination.script);
    const result=await prepareWithdrawal((method,params)=>pudgeRpc(method,params),market.manifest,owner,rawQuantity,destination.script,account.fundingHint,await fundingReservations(market.genesis,owner),current.client) as Omit<Review,'destination'>;
    console.info('Withdrawal review prepared',Math.round(performance.now()-started));
    if(result.quantity!==rawQuantity)throw Error('Withdrawal amount changed during preparation');
    setReview({...result,destination:destination.toString()});setMessage('');
    return result;
  };

  const submit=async()=>{
    if(working.current)return;working.current=true;setBusy(true);
    const toastId=toast.loading(label('Preparing withdrawal review','正在准备提取审查'));
    try{
      if(!navigator.locks)throw Error('Exclusive withdrawal lock unavailable');
      await navigator.locks.request(`roveko-gate2-trade-${owner.toLowerCase()}`,{mode:'exclusive',ifAvailable:true},async lock=>{
        if(!lock)throw Error('Another withdrawal is in progress');
        assertWalletFundingAvailable(localStorage,market.genesis,owner);
        if(localStorage.getItem(journalKey))throw Error('A previous withdrawal requires reconciliation');
        const prepared=review;if(!prepared){await prepare();toast.success(label('Review ready','审查已准备'),{id:toastId,description:label('Check the amount, fee and capacity before approving.','批准前请检查数量、手续费和容量。')});return;}
        const current=active.current;if(!current||current!==signer||!await current.isConnected())throw Error('Wallet changed before approval');
        assertInputsFree(await fundingReservations(market.genesis,owner),prepared.inputs,2);
        await validateFresh(prepared,current);
        toast.loading(approveInWallet,{id:toastId});
        let signed:ccc.Transaction;
        try{signed=jqt?await signJqtReview(current,prepared.transaction,prepared.inputs,ccc.Script.from(prepared.inputs[2].lock),2,()=>validateFresh(prepared,current))
          :await current.signTransaction(clone(prepared.transaction));}
        catch(error){
          const walletError=error as {code?:unknown;message?:unknown}|null;
          if(String(walletError?.code)==='4001'||/reject|denied|declined|cancel/i.test(String(walletError?.message??error))){
            const declined=label('Wallet signing was declined. Brant did not submit the withdrawal.','已拒绝签名。Brant 未提交提取交易。');
            setMessage(declined);toast.info(declined,{id:toastId});return;
          }
          throw error;
        }
        if(!jqt)verifyInitializationSignature(prepared.transaction,signed,prepared.inputs.map(cell=>({lock:cell.lock})),2,owner);
        await validateFresh(prepared,current);
        assertWalletFundingAvailable(localStorage,market.genesis,owner);
        assertInputsFree(await fundingReservations(market.genesis,owner),prepared.inputs,2);
        if(localStorage.getItem(journalKey))throw Error('A previous withdrawal requires reconciliation');
        const record:Attempt={...(market.id==='pudge-xudt'?{}:{market:market.identity}),version:1,genesis:market.genesis,owner,txHash:signed.hash(),quantity:prepared.quantity.toString(),transaction:cccA.JsonRpcTransformers.transactionFrom(signed)};
        const raw=JSON.stringify(record);localStorage.setItem(journalKey,raw);setStage('Submitting');setAttemptRaw(raw);setReview(null);
        toast.loading(label('Broadcasting approved withdrawal','正在广播已批准的提取交易'),{id:toastId});
        const submitted=await waitForSubmission(()=>current.client.sendTransaction(signed));
        if(submitted.toLowerCase()!==record.txHash.toLowerCase())throw Error('Wallet returned a different transaction hash; reconcile before retrying');
        toast.success(label('Withdrawal submitted','提取交易已提交'),{id:toastId,description:record.txHash});
        setMessage(label('Waiting for Pudge confirmation.','正在等待 Pudge 确认。'));
        await reconcile(true);
      });
    }catch(error){
      const unresolved=!!localStorage.getItem(journalKey);
      if(unresolved)setStage('Submission status unknown');
      const text=unresolved?label('Check the recorded withdrawal before trying again.','重试前请核对已记录的提取交易。'):safeSigningError(error).message;
      setMessage(text);toast.error(unresolved?label('Submission status unknown','提交状态未知'):label('Withdrawal not submitted','未提交提取交易'),{id:toastId,description:text});
    }finally{working.current=false;setBusy(false);}
  };

  const canPrepare=walletAvailable&&balanceReady&&balance>0n&&signer&&account.state==='ready'&&(jqt||account.balanceState==='ready')&&account.owner.toLowerCase()===owner.toLowerCase()&&!attemptRaw&&!busy;
  const pendingHash=withdrawalHash(attemptRaw)||(receipt?.key===journalKey?receipt.hash:'');
  let entered=0n;try{entered=parseTokenAmount(quantity,market.token.decimals??0);}catch{}
  // Only the lock size matters for the funding estimate. The review uses the actual wallet lock.
  const wallet=ccc.Script.from(account.profile==='joyid-main'
    ?{codeHash:pudgeJoyIdCodeHash,hashType:'type',args:'0x0001'+'00'.repeat(20)}
    :account.profile==='pudge-omnilock'?
    {codeHash:pudgeOmniCode,hashType:'type',args:'0x12'+'00'.repeat(21)}
    :{codeHash:'0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8',hashType:'type',args:'0x'+'00'.repeat(20)});
  const overhead=changeCapacity(wallet)+PUDGE_TRADE_FEE;
  let requiredFunding=0n;
  try{
    const token=ccc.Script.from(market.manifest.scripts.token);
    requiredFunding=BigInt(ccc.CellOutput.from({capacity:0,lock:wallet,type:token}).occupiedSize+16)*100_000_000n+overhead;
  }catch{}
  const maxCell=account.hasFundingCell&&account.availableToTrade!==''?BigInt(account.availableToTrade)+overhead:0n;
  const insufficientFunding=account.balanceState==='ready'&&requiredFunding>0n&&maxCell<requiredFunding;
  return <section className="space-y-3 border-t border-[var(--hover)] pt-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="m-0 text-sm font-semibold">{label('Withdraw to wallet','提取到钱包')}</h2><p>{label('Move tokens from Brant custody to your connected Pudge wallet.','将 Brant 托管中的代币提取到已连接的 Pudge 钱包。')}</p>{(market.token.decimals??0)>0&&<p>{label('Brant displays fractional tokens; external wallets may show raw xUDT units.','Brant 显示小数代币；外部钱包可能显示原始 xUDT 单位。')}</p>}<p className="mb-0 mt-1 text-sm text-[var(--ink-2)]">{balanceReady?formatTokenAmount(balance,market.token.decimals??0)+' '+market.token.symbol:label('Custody balance unverified','托管余额未经验证')}</p></div></div>
    <div className="grid gap-3 sm:grid-cols-[minmax(180px,260px)_1fr] sm:items-end"><label htmlFor="withdraw-quantity" className="text-[11px] text-[var(--muted)]">{copy(locale,'quantity')}<input id="withdraw-quantity" inputMode="decimal" value={quantity} onChange={event=>{setQuantity(event.target.value);setReview(null);}} className="mt-1 min-h-10 w-full rounded-[3px] border border-[var(--line)] bg-[var(--sunken)] px-3 text-sm tabular-nums text-[var(--ink)] outline-none focus:border-[var(--muted)]" /></label>
      <div className="flex flex-wrap gap-2">{[25,50,75,100].map(percent=><button key={percent} type="button" disabled={!canPrepare} onClick={()=>{setQuantity(formatTokenAmount((balance*BigInt(percent))/100n,market.token.decimals??0));setReview(null);}} className="min-h-10 rounded-[3px] border border-[var(--line)] px-3 text-xs text-[var(--ink-2)] disabled:opacity-40">{percent}%</button>)}</div></div>
    {review&&<dl className="grid gap-2 border-y border-[var(--hover)] py-3 text-[11px] sm:grid-cols-3"><div><dt className="text-[var(--muted)]">{copy(locale,'amount')}</dt><dd className="m-0 mt-1 text-[var(--ink)]">{formatTokenAmount(review.quantity,market.token.decimals??0)} {market.token.symbol}</dd></div><div><dt className="text-[var(--muted)]">{copy(locale,'fee')}</dt><dd className="m-0 mt-1 text-[var(--ink)]">{formatCkb(review.fee)} CKB</dd></div><div><dt className="text-[var(--muted)]">{label('CKB capacity held in your token Cell','代币 Cell 中保留的 CKB 容量')}</dt><dd className="m-0 mt-1 text-[var(--ink)]">{formatCkb(review.tokenCapacity)} CKB<p>{label("This capacity becomes reusable when the Cell is validly spent.","有效花费 Cell 后可重新使用该容量。")}</p></dd></div><div className="sm:col-span-3"><dt>{label('Destination wallet','目标钱包')}</dt><dd className="m-0 break-all">{review.destination}</dd></div><div>{label('Internal balance after withdrawal','提取后内部余额')} · {formatTokenAmount(review.internalAfter,market.token.decimals??0)} {market.token.symbol}</div><div>{label('Expected external wallet balance','预计外部钱包余额')} · {formatTokenAmount(review.externalAfter,market.token.decimals??0)} {market.token.symbol}</div></dl>}
    <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={!canPrepare||entered<=0n||entered>balance} onClick={()=>void submit()} className="min-h-10 rounded-[3px] bg-[var(--buy)] px-4 text-xs font-semibold text-[var(--on-buy)] disabled:cursor-not-allowed disabled:opacity-40">{busy?(review?approveInWallet:label('Preparing withdrawal','正在准备提取')):attemptRaw?stage:review?label('Approve and withdraw','批准并提取'):label('Review withdrawal','审查提取')}</button></div>
    {account.balanceState!=='ready'&&<p role="status">{label('Refresh verified wallet funding before withdrawing.','提取前请刷新并验证钱包资金。')} <button type="button" onClick={()=>void account.refresh()}>{label('Refresh','刷新')}</button></p>}
    {insufficientFunding&&<p role="status">{account.eligibleCapacity!==''&&BigInt(account.eligibleCapacity)>=requiredFunding?label('Withdrawal funding is split across Cells. Prepare trading funds before withdrawing.','提取资金分散在多个 Cell 中，请先准备交易资金。'):label('Not enough eligible CKB for the token Cell, change and fee.','合格 CKB 不足以支付代币 Cell、找零和手续费。')}</p>}
    {attemptRaw&&!busy&&<button type="button" onClick={()=>void reconcile()}>{label('Check withdrawal status','核对提取状态')}</button>}
    {pendingHash&&<a className="block break-all text-xs text-[var(--buy)] underline" href={"https://pudge.explorer.nervos.org/transaction/"+pendingHash} target="_blank" rel="noreferrer">{pendingHash}</a>}
    {message&&<p role="status" className="m-0 break-words text-[11px] text-[var(--ink-2)]">{message}</p>}
  </section>;

  async function validateFresh(prepared:Review,current:NonNullable<typeof signer>){
    const [walletGenesis,rpcGenesis]=await Promise.all([current.client.getHeaderByNumber(0),pudgeRpc<string>('get_block_hash',['0x0'])]);
    if(active.current!==current||!await current.isConnected()||(await current.getRecommendedAddressObj()).script.hash().toLowerCase()!==owner.toLowerCase()||walletGenesis?.hash?.toLowerCase()!==market.genesis.toLowerCase()||rpcGenesis.toLowerCase()!==market.genesis.toLowerCase())throw Error('Wallet or Pudge network changed');
    for(let index=0;index<prepared.inputs.length;index++){
      const expected=prepared.inputs[index],input=prepared.transaction.inputs[index];
      const row=await pudgeRpc<any>('get_live_cell',[{tx_hash:input.previousOutput.txHash,index:ccc.numToHex(input.previousOutput.index)},true]);
      const script=(value:any)=>value?ccc.Script.from({codeHash:value.code_hash,hashType:value.hash_type,args:value.args}).hash().toLowerCase():'';
      if(row?.status!=='live'||!row.cell||BigInt(row.cell.output.capacity)!==expected.capacity||row.cell.data.content.toLowerCase()!==expected.data.toLowerCase()||script(row.cell.output.lock)!==ccc.Script.from(expected.lock).hash().toLowerCase()||script(row.cell.output.type)!==(expected.type?ccc.Script.from(expected.type).hash().toLowerCase():''))throw Error('A reviewed withdrawal input changed; prepare again');
    }
    for(const [name,expected] of [['custody_smt',jqt?pudgeJoyIdCandidateCodes.custody:'0xeb824875d13277957fbca6b683cfb20d7a3232de4d1737fe5a3a20dbad858000'],['custody_marker',jqt?pudgeJoyIdCandidateCodes.custodyMarker:'0x21c973369f41486cd7d45b6a8aac18894b0f8bab69aea1e023e6a639baa7eadc'],['xudt','0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95']] as const){
      const dep=ccc.CellDep.from(market.manifest.deps[name]);
      const row=await pudgeRpc<any>('get_live_cell',[{tx_hash:dep.outPoint.txHash,index:ccc.numToHex(dep.outPoint.index)},true]);
      if(dep.depType!=='code'||row?.status!=='live'||!row.cell||ccc.hashCkb(row.cell.data.content).toLowerCase()!==expected)throw Error(`Unverified ${name} dependency`);
    }
    if(prepared.inputs[0].data.slice(34).toLowerCase()!==prepared.custodyRoot.slice(2).toLowerCase())throw Error('Custody root changed; prepare again');
  }
}

function withdrawalHash(raw:string) {
  if(!raw)return null;
  try {
    const hash=JSON.parse(raw)?.txHash;
    return typeof hash==='string'&&/^0x[0-9a-f]{64}$/i.test(hash)?hash:null;
  } catch {return null;}
}
