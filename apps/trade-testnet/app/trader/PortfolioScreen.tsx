"use client";

import {ccc} from '@ckb-ccc/core';
import {formatTokenAmount,tokenScale} from '../../lib/v2-engine/denomination';
import {PUDGE_TRADE_FEE} from '../../lib/v2-engine/market-capacity';
import {jqtMarket} from '../../lib/v2-engine/pudge-joyid-candidate-codes';
import Link from 'next/link';
import localFont from 'next/font/local';
import {useEffect,useState} from 'react';
import {useLocale} from '../i18n-provider';
import {useAccount} from './account-provider';
import {copy} from './copy';
import {formatCkb,pudgeRpc} from './rpc';
import TraderShell from './shell';
import type {MarketData} from './types';
import {useMarketSelection} from './use-market-selection';
import {useMarketData} from './use-market-data';
import {useOwnerPosition} from './use-owner-position';
import {invalidateExternalBalance,isExternalBalanceCurrent,type ExternalBalance} from './external-balance';
import WithdrawalPanel from './WithdrawalPanel';
import './portfolio.css';

const geist = localFont({src:'../../node_modules/next/dist/next-devtools/server/font/geist-latin.woff2',weight:'100 900'});
export function PortfolioScreen({embedded}:{embedded?:boolean}={}){
  const selection=useMarketSelection();
  const account=useAccount(),query=useMarketData(selection.id),market=query.data,owner=account.state==='ready'?account.owner:'';
  const position=useOwnerPosition(owner,market);
  const tokenHash=market?.token.typeHash;
  const [external,setExternal]=useState<ExternalBalance|null>(null);
  const [scan,setScan]=useState<{key:string;state:'refreshing'|'ready'|'failed'}|null>(null);
  const [retryScan,setRetryScan]=useState(0);
  const [,updateFreshness]=useState(0);
  const root=market?.custodyRoot;
  const identity=market?.identity;
  const balanceKey=JSON.stringify([owner,account.address,market?.genesis,identity,tokenHash,root]);
  useEffect(()=>{
    if(!external)return;
    const timer=setTimeout(()=>updateFreshness(value=>value+1),Math.max(0,external.expiresAt-Date.now()));
    return()=>clearTimeout(timer);
  },[external]);
  useEffect(()=>{
    setExternal(previous=>previous?.key===balanceKey?previous:null);
    if(!owner||!identity||!tokenHash||!root||!account.address)return;
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    const script=(value:ccc.Script)=>({code_hash:value.codeHash,hash_type:value.hashType,args:value.args});
    const refresh=async()=>{
      if(!active)return;
      setScan({key:balanceKey,state:'refreshing'});
      try{
        const lock=(await ccc.Address.fromString(account.address,new ccc.ClientPublicTestnet())).script;
        if(lock.hash()!==owner)throw Error('Wallet changed');
        const token=ccc.Script.from(market!.manifest.scripts.token);
        if(token.hash()!==tokenHash)throw Error('Token identity mismatch');
        const query={script:script(lock),script_type:'lock',script_search_mode:'exact',filter:{script:script(token)},with_data:true};
        const [indexed,tip]=await Promise.all([
          pudgeRpc<{block_number:string;block_hash:string}>('get_indexer_tip'),
          pudgeRpc<{number:string}>('get_tip_header'),
        ]);
        if(BigInt(tip.number)-BigInt(indexed.block_number)>6n)throw Error('Wallet indexer is catching up');
        const page=await pudgeRpc<{objects:{out_point:unknown}[]}>('get_cells',[query,'asc','0x64']);
        if(page.objects.length>=100)throw Error('Wallet cell page is incomplete');
        const cells=await Promise.all(page.objects.map(row=>pudgeRpc('get_live_cell',[row.out_point,true])));
        let balance=0n;
        for(const row of cells){
          const matches=(actual:any,expected:ccc.Script)=>actual?.code_hash===expected.codeHash&&actual.hash_type===expected.hashType&&actual.args===expected.args;
          const data=row.cell?.data.content;
          if(row.status!=='live'||!matches(row.cell?.output.lock,lock)||!matches(row.cell?.output.type,token)||!/^0x[0-9a-f]{32}$/i.test(data))throw Error('Wallet token Cell changed');
          balance+=BigInt('0x'+data.slice(2).match(/../g).reverse().join(''));
        }
        const [canonical,after]=await Promise.all([pudgeRpc('get_block_hash',[indexed.block_number]),pudgeRpc('get_indexer_tip')]);
        // New blocks arrive during a read. Only a replaced block makes these confirmed cells doubtful.
        if(canonical!==indexed.block_hash||BigInt(after.block_number)===BigInt(indexed.block_number)&&after.block_hash!==indexed.block_hash)throw Error('Wallet indexer changed');
        if(active){
          setExternal({key:balanceKey,balance,expiresAt:Date.now()+30_000});
          setScan({key:balanceKey,state:'ready'});
        }
      }catch{
        if(active){
          setExternal(previous=>invalidateExternalBalance(previous,balanceKey));
          setScan({key:balanceKey,state:'failed'});
        }
      }finally{if(active)timer=setTimeout(refresh,10000);}
    };
    void refresh();
    return()=>{active=false;clearTimeout(timer);};
  },[owner,tokenHash,root,identity,account.address,balanceKey,retryScan]);
  const matching=external?.key===balanceKey ? external : null;
  const walletBalance=matching?.balance??null;
  const scanState=scan?.key===balanceKey ? scan.state : 'refreshing';
  const currentWallet=isExternalBalanceCurrent(matching,balanceKey,Date.now());
  const walletState=matching&&!currentWallet&&scanState!=='failed'?'expired':scanState;
  return <PortfolioOverview account={account} market={market} position={position} embedded={embedded}
    walletBalance={walletBalance} currentWallet={currentWallet} walletState={walletState} retryWallet={()=>setRetryScan(value=>value+1)} marketError={query.error} refreshMarket={query.refresh}>
    <label>Market <select aria-label="Portfolio market" value={selection.id} onChange={event=>selection.select(event.target.value)}>{selection.options.map(option=><option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
    {selection.error&&<p role="status">{selection.error}</p>}
    {market&&owner&&account.profile==='isolated-omnilock'&&<p>Use the standalone isolated OmniLock recovery signer with this same data1 owner address.</p>}
    {market&&owner&&(!account.profile||((account.profile==='joyid-main'||account.profile==='pudge-omnilock')&&market.id===jqtMarket))&&<WithdrawalPanel key={owner+market.genesis+market.identity} market={market} owner={owner}
      balance={BigInt(position.balance||'0')} balanceReady={position.state==='ready'}
      onConfirmed={async()=>{await Promise.all([query.refresh(),account.refresh()]);position.retry();}}/>}
  </PortfolioOverview>;
}

export function PortfolioOverview({account, market, position, walletBalance, currentWallet, walletState, retryWallet, marketError='', refreshMarket, children,embedded=false}: {
  account: ReturnType<typeof useAccount>;
  market: MarketData | null;
  position: ReturnType<typeof useOwnerPosition>;
  walletBalance: bigint | null;
  currentWallet: boolean;
  walletState: 'refreshing'|'ready'|'failed'|'expired';
  retryWallet: () => void;
  marketError?: string;
  refreshMarket?: () => Promise<void>;
  children?: React.ReactNode;
  /** Show only this market's balances inside the full portfolio. */
  embedded?:boolean;
}) {
  const {locale}=useLocale();
  const zh=locale==='zh-CN';
  const ready=account.state==='ready';
  const ckbCurrent=account.balanceState==='ready';
  const custodyCurrent=position.state==='ready' && position.balance!=='';
  const total=custodyCurrent && currentWallet && walletBalance!==null
    ? formatTokenAmount(BigInt(position.balance)+walletBalance,market?.token.decimals??0) : null;
  const verified=zh?'已验证':'Verified';
  const unavailable=copy(locale,'notAvailable');
  const checking=zh?'正在检查':'Checking';
  const lastKnown=zh?'上次验证余额':'Last verified balance';
  const refreshing=zh?'正在刷新':'Refreshing';
  const walletStatus=walletState==='failed'
    ? (zh?'钱包余额刷新失败':'Wallet balance refresh failed')
    : walletState==='expired' ? (zh?'钱包余额验证已过期':'Wallet balance verification expired')
    : walletState==='refreshing' ? refreshing : verified;
  const symbol=market?.token.symbol;
  const status=(current:boolean, hasValue:boolean)=>current ? verified : hasValue ? lastKnown : checking;
  const opening=account.state==='checking'||account.state==='connecting';
  const content=<div className={embedded?'xc-earlier':`portfolio-overview ${geist.className}`}>
    {embedded?<h2>{zh?'RVK 与 JQT 余额':'RVK and JQT balances'}</h2>:<header className="portfolio-heading">
      <h1>{copy(locale,'portfolio')}</h1><p className="portfolio-lede">{zh?'按位置列出你的资产。并非所有余额都能立即使用。':'Your assets by location. Not every balance can be spent right away.'}</p>
      {ready && <p title={account.address}>{zh?'已连接钱包':'Connected wallet'} · <span>{account.address.slice(0,12)}…{account.address.slice(-8)}</span></p>}
    </header>}
    {!ready ? <section className="portfolio-surface portfolio-connect">
      <div className="portfolio-connect-copy"><h2>{copy(locale,'connect')}</h2>
      <p>{zh?'连接 Pudge 钱包，查看你的 CKB 和代币。':'Connect a Pudge wallet to see your CKB and tokens.'}</p>
      {account.error && <p role="alert">{account.error}</p>}
      <button type="button" className="portfolio-primary" disabled={opening} onClick={account.connect}>{opening?copy(locale,'walletChecking'):copy(locale,'connect')}</button></div>
      <ul className="portfolio-ghost" aria-hidden="true">{(zh?['钱包中','可交易','由 Brant 持有']:['In your wallet','Ready to trade','Held by Brant']).map(l=><li key={l}><span>{l}</span><i/></li>)}</ul>
    </section> : <div className="portfolio-layout">
      <section className="portfolio-surface portfolio-assets" aria-label={zh?'资产':'Assets'}>
        {!embedded&&<div className="portfolio-asset">
          <div className="portfolio-asset-heading"><span aria-hidden="true" className="portfolio-mark">C</span><h2>CKB</h2></div>
          <div className="portfolio-balances">
            <Balance label={zh?'钱包 CKB 总容量':'Total wallet CKB capacity'} value={account.totalCapacity===''?null:formatCkb(account.totalCapacity)} unit="CKB" state={account.balanceState==='error'?unavailable:status(ckbCurrent,account.totalCapacity!=='')}/>
            <Balance label={zh?'合格的纯 CKB 容量':'Eligible plain CKB capacity'} value={ckbCurrent&&account.eligibleCapacity!==''?formatCkb(account.eligibleCapacity):null} unit="CKB" state={ckbCurrent?verified:checking}/>
            <Balance label={zh?'被代币 Cell 或其他用途占用':'Locked in token Cells'} note={zh?'推算值：总容量减合格容量':'Derived: total minus tradable'} value={ckbCurrent&&account.totalCapacity!==''&&account.eligibleCapacity!==''&&BigInt(account.totalCapacity)>=BigInt(account.eligibleCapacity)?formatCkb(BigInt(account.totalCapacity)-BigInt(account.eligibleCapacity)):null} unit="CKB" state={zh?'不能作为交易资金':'Not available as trading funds'}/>
            <Balance label={zh?'最大单笔购买预算（含手续费）':'Maximum single-Cell Buy budget (including fee)'} value={ckbCurrent&&account.availableToTrade!==''&&account.hasFundingCell?formatCkb(BigInt(account.availableToTrade)+PUDGE_TRADE_FEE):null} unit="CKB"
              state={account.balanceState==='indexer-lag'?copy(locale,'walletIndexing'):ckbCurrent?(account.hasFundingCell?verified:(zh?'没有合格的资金 Cell':'No eligible funding Cell')):account.balanceState==='error'?unavailable:checking}/>
            <p>{(zh?'交易使用一个合格 Cell，并保留找零容量；其他 Cell 和代币占用的 CKB 不计入单笔预算。':'A trade uses one eligible Cell and reserves returned change. Other Cells and CKB held in token Cells cannot fund that single trade.')}</p>
          </div>
          {account.error&&<p role="status">{account.error} <button type="button" onClick={()=>void account.refresh()}>{copy(locale,'retry')}</button></p>}
        </div>}
        {market && symbol && <div className="portfolio-asset">
          <div className="portfolio-asset-heading"><span aria-hidden="true" className="portfolio-mark portfolio-mark-rvk">{symbol[0]}</span><div><h2>{symbol}</h2><p>{market.token.name}</p></div><Link href={'/market/'+market.id}>{copy(locale,'trade')} ↗</Link></div>
          <div className="portfolio-rvk-total"><Balance label={zh?`${symbol} 总额`:`Total ${symbol}`} value={total} unit={symbol} state={total===null?(zh?'等待两个余额完成验证':'Awaiting both balance checks'):walletState==='refreshing'?refreshing:verified}/></div>
          <div className="portfolio-balances">
            <Balance label={zh?'Brant 内可用':'Available in Brant'} value={position.balance!==''?formatTokenAmount(BigInt(position.balance),market?.token.decimals??0):null} unit={symbol} state={position.state==='unavailable'?(position.balance!==''?lastKnown:unavailable):status(custodyCurrent,position.balance!=='')}/>
            <Balance label={zh?'钱包内':'In your wallet'} value={walletBalance===null?null:formatTokenAmount(walletBalance,market?.token.decimals??0)} unit={symbol} state={walletBalance!==null&&!currentWallet?lastKnown+" · "+walletStatus:walletStatus}/>
          </div>
          {(walletState==='failed'||walletState==='expired')&&<p role='status'>{walletStatus} <button type='button' onClick={retryWallet}>{copy(locale,'retry')}</button></p>}
          {position.state==='unavailable'&&<p role="alert">{position.error||copy(locale,'holdingsUnavailable')} <button type="button" onClick={position.retry}>{copy(locale,'retry')}</button></p>}
        </div>}
        {marketError && <p role="alert">{copy(locale,'unavailable')} {refreshMarket&&<button type="button" onClick={()=>void refreshMarket()}>{copy(locale,'retry')}</button>}</p>}
      </section>
      {children && <aside className="portfolio-surface portfolio-management" aria-label={zh?'资产管理':'Asset management'}>
        <h2>{zh?'提取与恢复':'Withdraw and recover'}</h2>
        <p className="portfolio-caveat">{zh?'自助提取目前只在 RVK 市场测试过。请勿默认其他市场也可用。':'Self-service withdrawal is tested only for the RVK market. Do not assume it works elsewhere.'}</p>
        <div className="portfolio-withdrawal">{children}</div>
      </aside>}
    </div>}
  </div>;
  return embedded?content:<TraderShell wide>{content}</TraderShell>;
}

function Balance({label,value,unit,state,note}: {label:string;value:string|null;unit:string;state:string;note?:string}) {
  return <div className="portfolio-balance"><dl>
    <div className="portfolio-balance-label"><dt>{label}</dt><p>{state}{note?<> · {note}</>:null}</p></div>
    <dd>{value===null?'—':<><span>{value}</span> <small>{unit}</small></>}</dd>
  </dl></div>;
}
