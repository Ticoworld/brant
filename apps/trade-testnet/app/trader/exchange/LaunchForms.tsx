"use client";

import Link from 'next/link';
import {useEffect,useState} from 'react';
import {copy} from '../copy';
import {CheckIcon} from '../../design/icons';
import {TokenMark} from '../TradePreview';
import {parseTokenAmount,tokenScale} from '../../../lib/v2-engine/denomination';
import {amountText,api,brief,ckbText,friendly,parsePoint,usePolled,useText,type Point} from './client';
import type {ExchangeMarket} from '../../../lib/v2-engine/exchange-catalog';
import {useExchange,type ExchangeConfig} from './use-exchange';
import {ActionSheet,TransactionStatus,costRows,useAction} from './Status';

const field='launch-field mt-2 w-full min-h-11 px-3';
const ticker=(value:string)=>value.toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,10);

export function CreateToken(config:ExchangeConfig){
  const exchange=useExchange(config),{wallet,account}=exchange,{t,locale}=useText(),action=useAction(exchange);
  const [form,setForm]=useState({name:'',symbol:'',supply:'1000000',price:'0.01',decimals:'8',fees:true});
  const [launched,setLaunched]=useState<{id:string;market:string;symbol:string}>();
  const set=(change:Partial<typeof form>)=>setForm({...form,...change});
  const decimals=Number(form.decimals);
  let raise=0n;
  try{raise=parseTokenAmount(form.supply,decimals)*parseTokenAmount(form.price,8)/tokenScale(decimals);}catch{}
  const confirmed=!!launched&&exchange.active?.id===launched.id&&exchange.active.state==='confirmed';
  const step=confirmed||exchange.active?.state==='submitted'&&!!launched?2:action.pending?1:0;
  const steps=[t('Token details','代币详情'),t('Check and approve','核对并批准'),t('Live market','市场上线')];
  const review=()=>action.start('launch',async()=>{
    const supply=parseTokenAmount(form.supply,decimals);
    if(!supply||!raise)throw Error(t('Enter a supply and a price above zero.','请输入大于零的供应量和价格。'));
    const result=await exchange.prepare({action:'operation',operation:{action:'launch',supply:supply.toString(),raise:raise.toString(),collectorFees:form.fees},
      label:{name:form.name.trim(),symbol:form.symbol,decimals}});
    const {ccc}=await import('@ckb-ccc/core'),{cccA}=await import('@ckb-ccc/core/advanced');
    const type=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(result.transaction)).outputs[0].type;
    if(type)setLaunched({id:result.id,market:type.hash(),symbol:form.symbol});
    return {title:t(`Launch ${form.symbol}`,`发行 ${form.symbol}`),review:result,confirm:t('Launch token','发行代币'),done:t(`${form.symbol} launched.`,`${form.symbol} 已发行。`),rows:[
      [t('Fixed supply','固定供应量'),amountText(supply,decimals,8)+' '+form.symbol],[t('Price per token','单价'),form.price+' CKB'],
      [t('CKB held by the market','市场占用的 CKB'),ckbText(result.deposited??'0')+' CKB',true],...costRows(result,exchange,t)],
      note:t('This CKB keeps the market on chain and stays there permanently. You cannot withdraw it. The supply is fixed: nobody can create more tokens later.','这笔 CKB 用于在链上存放市场，将永久锁定且无法取回。供应量固定，之后无人可以增发。')};
  });
  return <>
    <ol className="launch-steps">{steps.map((label,index)=><li key={label} aria-current={step===index?'step':undefined} data-done={step>index}><span className="launch-step-n" aria-hidden="true">{step>index?<CheckIcon/>:index+1}</span>{label}</li>)}</ol>
    <div className="xc-stack"><TransactionStatus exchange={exchange}/></div>
    <div className="launch-grid">
      <section className="min-w-0">
        {confirmed?<div className="xc-done"><h2 className="launch-h2">{launched.symbol} {t('is live','已上线')}</h2><p>{t('Be the first to buy, or share the market with others.','你可以率先买入，或将市场分享给他人。')}</p>
          <div className="xc-asset-actions"><Link className="b-btn b-btn--brand" href={'/market/'+launched.market}>{t('Open market','打开市场')}</Link>
            <button type="button" className="b-btn" onClick={()=>{setLaunched(undefined);exchange.dismiss();set({name:'',symbol:''});}}>{t('Create another token','再创建一个代币')}</button></div></div>
        :<><h2 className="launch-h2">{steps[0]}</h2>
          <form className="mt-6 grid gap-6 text-sm" onSubmit={event=>{event.preventDefault();if(!wallet)account.connect();else void review();}}>
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3 sm:gap-5">
              <label>{t('Token name','代币名称')}<input className={field} required maxLength={40} value={form.name} onChange={event=>set({name:event.target.value})}/></label>
              <label>{t('Ticker','代币符号')}<input className={field} required maxLength={10} value={form.symbol} onChange={event=>set({symbol:ticker(event.target.value)})}/></label>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <label>{t('Total supply','总供应量')}<input className={field} required inputMode="decimal" value={form.supply} onChange={event=>set({supply:event.target.value})}/></label>
              <label>{t('Price per token (CKB)','单价（CKB）')}<input className={field} required inputMode="decimal" value={form.price} onChange={event=>set({price:event.target.value})}/></label>
            </div>
            <details className="text-sm"><summary className="text-[var(--ink-2)]">{t('More options','更多选项')}</summary>
              <label className="mt-3 block">{t('Smallest unit (decimal places)','最小单位（小数位数）')}<select className={field} value={form.decimals} onChange={event=>set({decimals:event.target.value})}>{[0,1,2,3,4,5,6,7,8].map(value=><option key={value} value={value}>{value}</option>)}</select></label>
              <label className="xc-check mt-3"><input type="checkbox" checked={form.fees} onChange={event=>set({fees:event.target.checked})}/>{t('0.30% trade fee, which also rewards communities that bring traders','收取 0.30% 手续费，其中一部分奖励带来交易者的社区')}</label>
            </details>
            <button className="launch-primary min-h-11 px-5 font-semibold justify-self-start" disabled={!!action.busy||exchange.pending||!!wallet&&(!form.name.trim()||!form.symbol)}>
              {!wallet?copy(locale,'connect'):action.busy?t('Preparing…','正在准备…'):steps[1]}</button>
          </form></>}
      </section>
      <aside className="launch-aside" aria-label={t('Launch summary','发行摘要')}>
        <div className="flex min-w-0 items-center gap-4"><span aria-hidden="true" className="grid size-16 shrink-0 place-items-center launch-logo-prev bg-[var(--raised)] text-xl font-semibold text-[var(--ink-2)]">{form.symbol.slice(0,2)||'—'}</span>
          <div className="min-w-0 break-words"><h2 className="launch-token-name">{form.name.trim()||t('Token preview','代币预览')}</h2><p className="mb-0 mt-1 text-sm text-[var(--ink-2)]">{form.symbol||t('TICKER','符号')} / CKB</p></div></div>
        <Amount label={t('Fixed supply','固定供应量')} value={/^\d+$/.test(form.supply)?BigInt(form.supply).toLocaleString('en-US'):form.supply||'—'}/>
        <Amount label={t('Price per token','单价')} value={(form.price||'—')+' CKB'}/>
        <Amount label={t('Raised if every token sells','全部售出后的总额')} value={raise?ckbText(raise,2)+' CKB':'—'}/>
        <section className="launch-explain"><h3>{t('How a launch works','发行如何运作')}</h3><ol>
          <li><strong>{t('The market holds every token.','市场持有全部代币。')}</strong> {t('You start with none. Buy your own on the same terms as everyone else.','你起初不持有代币，需按与他人相同的条件买入。')}</li>
          <li><strong>{t('Buyers fund the market.','买家为市场提供资金。')}</strong> {t('The CKB they pay stays in the market, so they can sell back at any time.','买家支付的 CKB 留在市场中，因此可随时卖回。')}</li>
          <li><strong>{t('One approval, fixed supply.','一次批准，供应量固定。')}</strong> {t('You approve one transaction. Nobody can create more tokens later.','你只需批准一笔交易，之后无人可以增发。')}</li></ol></section>
      </aside>
    </div>
    <ActionSheet action={action} exchange={exchange}/>
  </>;
}

type WalletToken={id:string;source:Point;amount:string;listed?:string};
export function ImportToken(config:ExchangeConfig){
  const exchange=useExchange(config),{wallet,account}=exchange,{t,locale}=useText();
  const held=usePolled(wallet&&(signal=>api<WalletToken[]>({action:'walletTokens',owner:wallet.owner},signal)),wallet?.owner.hash()??'',60_000);
  const [chosen,setChosen]=useState(''),[reference,setReference]=useState(''),[name,setName]=useState(''),[symbol,setSymbol]=useState(''),[decimals,setDecimals]=useState('8');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState<ExchangeMarket>();
  const tokens=held.data?.filter(token=>!token.listed)??[],listed=held.data?.filter(token=>token.listed)??[];
  useEffect(()=>{if(!chosen&&tokens.length)setChosen(tokens[0].id);},[chosen,tokens]);
  const picked=tokens.find(token=>token.id===chosen);
  const submit=async()=>{
    setBusy(true);setError('');
    try{
      const source=reference?parsePoint(reference):picked?.source;
      if(!source)throw Error(t('Choose a token first.','请先选择代币。'));
      setDone(await api<ExchangeMarket>({action:'import',source,name:name.trim(),symbol,decimals:Number(decimals)}));
    }catch(cause){setError(friendly(cause,t));}finally{setBusy(false);}
  };
  if(done)return <div className="xc-done"><h2 className="launch-h2">{done.symbol} {t('is listed','已上架')}</h2><p>{t('It can be traded as soon as someone places an order. Place the first one to set a price.','有人挂单后即可交易。你可以提交首个订单来设定价格。')}</p>
    <div className="xc-asset-actions"><Link className="b-btn b-btn--brand" href={'/portfolio?manage=maker&asset='+done.id}>{t('Place the first order','提交首个订单')}</Link><Link className="b-btn" href={'/market/'+done.id}>{t('Open market','打开市场')}</Link></div></div>;
  return <div className="launch-grid">
    <section className="min-w-0">
      <h2 className="launch-h2">{t('List a token you hold','上架你持有的代币')}</h2>
      <form className="mt-6 grid gap-6 text-sm" onSubmit={event=>{event.preventDefault();void submit();}}>
        {!wallet?<p>{t('Connect your wallet to find its tokens, or paste a transaction below.','连接钱包以查找其中的代币，或在下方粘贴交易。')} <button type="button" className="b-btn b-btn--brand" onClick={account.connect}>{copy(locale,'connect')}</button></p>
        :held.loading?<p role="status">{t('Looking for tokens in your wallet…','正在查找钱包中的代币…')}</p>
        :tokens.length?<fieldset className="xc-checks"><legend>{t('Tokens in your wallet','钱包中的代币')}</legend>{tokens.map(token=><label key={token.id} className="xc-check">
          <input type="radio" name="token" checked={!reference&&chosen===token.id} onChange={()=>{setChosen(token.id);setReference('');}}/><TokenMark symbol="?"/><code>{brief(token.id)}</code> <span>{t('Balance','余额')} {amountText(token.amount,Number(decimals),4)}</span></label>)}</fieldset>
        :<p role="status">{held.error?t('Your wallet tokens could not be read.','无法读取钱包代币。'):t('No unlisted tokens found in this wallet.','此钱包中没有未上架的代币。')}</p>}
        {listed.length>0&&<p className="xc-hint">{t('Already listed','已上架')}: {listed.map((token,index)=><span key={token.id}>{index>0&&', '}<Link href={'/market/'+token.id}>{token.listed}</Link></span>)}</p>}
        <details><summary className="text-[var(--ink-2)]">{t('Token not shown? Use a transaction','没有看到代币？使用交易查找')}</summary>
          <label className="mt-3 block">{t('A transaction that contains the token','包含该代币的交易')}<input className={field} value={reference} placeholder="0x…" onChange={event=>setReference(event.target.value.trim())}/>
            <span className="xc-hint">{t('Add “:1” for its second output, and so on.','如为第二个输出，请在末尾添加“:1”，依此类推。')}</span></label></details>
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3 sm:gap-5">
          <label>{t('Token name','代币名称')}<input className={field} required maxLength={40} value={name} onChange={event=>setName(event.target.value)}/></label>
          <label>{t('Ticker','代币符号')}<input className={field} required maxLength={10} value={symbol} onChange={event=>setSymbol(ticker(event.target.value))}/></label></div>
        <label>{t('Smallest unit (decimal places)','最小单位（小数位数）')}<select className={field} value={decimals} onChange={event=>setDecimals(event.target.value)}>{[0,1,2,3,4,5,6,7,8].map(value=><option key={value} value={value}>{value}</option>)}</select>
          <span className="xc-hint">{t('Use the same setting as the token’s creator, or balances will look wrong.','请使用与代币创建者相同的设置，否则余额显示会有误。')}</span></label>
        {error&&<p className="b-banner" data-tone="error" role="alert">{error}</p>}
        <button className="launch-primary min-h-11 px-5 font-semibold justify-self-start" disabled={busy||!(reference||picked)}>{busy?t('Checking…','正在检查…'):t('List token','上架代币')}</button>
      </form>
    </section>
    <aside className="launch-aside"><section className="launch-explain"><h3>{t('How listing works','上架如何运作')}</h3><ol>
      <li><strong>{t('Listing is free.','上架免费。')}</strong> {t('Brant checks the token on CKB. Nothing leaves your wallet.','Brant 会在 CKB 上核对代币，你的钱包不会发生转账。')}</li>
      <li><strong>{t('Orders make the market.','订单构成市场。')}</strong> {t('Trading starts when someone places a buy or sell order.','有人提交买单或卖单后即可开始交易。')}</li>
      <li><strong>{t('Use the real name.','请使用真实名称。')}</strong> {t('Traders see that the name and ticker came from the person who listed it.','交易者会看到名称和符号由上架者提供。')}</li></ol></section></aside>
  </div>;
}
function Amount({label,value}:{label:string;value:string}){return <div className="launch-amount"><span>{label}</span><span>{value}</span></div>;}
