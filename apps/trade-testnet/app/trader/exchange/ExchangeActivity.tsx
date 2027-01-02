"use client";

import {useState} from 'react';
import {copy} from '../copy';
import {ExternalIcon} from '../../design/icons';
import {tokenScale} from '../../../lib/v2-engine/denomination';
import type {ExchangeMarket} from '../../../lib/v2-engine/exchange-catalog';
import {amountText,api,ckbText,explorer,reviveMarket,usePolled,useText,type Status} from './client';
import {useExchange,type ExchangeConfig} from './use-exchange';
import {TransactionStatus} from './Status';

type Row={key:string;hash:string;kind:'buy'|'sell'|'other';label:string;quantity?:string;gross?:string;released?:string;market?:ExchangeMarket;at?:number;state:string};

export default function ExchangeActivity({catalog,...config}:ExchangeConfig&{catalog:ExchangeMarket[]}){
  const exchange=useExchange(config),{wallet,account}=exchange,{t,locale}=useText();
  const [scope,setScope]=useState<'personal'|'market'>('personal'),[filter,setFilter]=useState<'all'|'buy'|'sell'>('all'),[marketId,setMarketId]=useState('');
  const owner=wallet?.owner.hash();
  const names:Record<string,string>={launch:t('Launched token','发行代币'),withdraw:t('Moved to wallet','转入钱包'),post:t('Placed order','提交挂单'),exit:t('Closed order','关闭订单'),
    register:t('Created community','创建社区'),claim:t('Collected rewards','领取奖励')};
  const list=usePolled<Row[]>(scope==='personal'&&!owner?undefined:async signal=>{
    if(scope==='market'){
      const views=await Promise.all(catalog.filter(market=>!marketId||market.id===marketId).map(async market=>reviveMarket(await api({action:'market',id:market.id},signal))));
      return views.flatMap(view=>view.executions.map((row,index):Row=>({key:view.market.id+index,hash:row.txHash,kind:row.side??'other',label:row.side?copy(locale,row.side):t('Trade','成交'),
        quantity:row.amount,gross:row.gross,market:view.market,at:Number(row.timestampMs),state:'confirmed'}))).sort((a,b)=>b.at!-a.at!);
    }
    return (await api<Status[]>({action:'activity',owner,script:wallet!.owner},signal)).map(({id,txHash,state,createdAt,settledAt,detail})=>{
      const market=catalog.find(item=>item.id===detail?.market),side=detail?.side;
      return {key:id,hash:txHash,kind:side??'other',label:(side?copy(locale,side):names[detail?.action??'']??t('Transaction','交易'))+(detail?.direct&&detail.action!=='post'?t(' (recovery)','（恢复）'):''),released:detail?.released,quantity:detail?.quantity,gross:detail?.gross,market,at:settledAt??createdAt,state};
    });
  },[scope,owner,marketId,locale].join(),scope==='market'?15_000:10_000,exchange.version+(exchange.active?.state??''));
  const rows=list.data?.filter(row=>(filter==='all'||row.kind===filter)&&(!marketId||row.market?.id===marketId));
  const state=(value:string)=>({confirmed:copy(locale,'confirmed'),submitted:t('Confirming','确认中'),'competing-spend':t('Not filled','未成交')} as Record<string,string>)[value]??value;
  const columns=[t('Type','类型'),t('Quantity','数量'),t('CKB traded','成交金额'),t('Average price','成交均价'),t('Time','时间'),t('Status','状态')];
  return <>
    <div className="activity-controls">
      <label>{t('Market','市场')} <select aria-label={t('Market','市场')} value={marketId} onChange={event=>setMarketId(event.target.value)}><option value="">{t('All markets','全部市场')}</option>{catalog.map(market=><option key={market.id} value={market.id}>{market.symbol} / CKB</option>)}</select></label>
      <div className="activity-scopes" role="group" aria-label={t('Activity scope','活动范围')}>{(['personal','market'] as const).map(value=><button key={value} type="button" aria-pressed={scope===value} onClick={()=>setScope(value)}>{value==='personal'?t('My activity','我的活动'):t('Market trades','市场成交')}</button>)}</div>
      <div className="activity-scopes activity-types" role="group" aria-label={t('Trade type','成交类型')}>{(['all','buy','sell'] as const).map(kind=><button key={kind} type="button" data-kind={kind} aria-pressed={filter===kind} onClick={()=>setFilter(kind)}>{kind==='all'?t('All','全部'):copy(locale,kind)}</button>)}</div>
    </div>
    <div className="xc-stack"><TransactionStatus exchange={exchange}/></div>
    <section className="activity-surface" aria-label={t('Transactions','交易记录')} aria-busy={list.loading}>
      {scope==='personal'&&!wallet?<div className="activity-empty"><p>{t('Connect your wallet to see your activity.','连接钱包以查看你的活动。')}</p><button type="button" onClick={account.connect}>{copy(locale,'connect')}</button></div>
      :!rows?<p className="activity-empty" role="status">{list.error?<>{t('Activity could not be loaded.','无法加载活动。')} <button type="button" onClick={list.refresh}>{copy(locale,'retry')}</button></>:t('Loading activity…','正在加载活动…')}</p>
      :!rows.length?<p className="activity-empty">{filter==='all'?t('Nothing here yet.','暂无记录。'):t('No trades match this filter','没有符合筛选条件的成交')}</p>
      :<><div className="activity-row activity-columns" aria-hidden="true">{columns.map(label=><span key={label}>{label}</span>)}<span/></div>
        {rows.slice(0,200).map(row=>{
          const decimals=row.market?.decimals??8,quantity=row.quantity?BigInt(row.quantity):0n,gross=row.gross?BigInt(row.gross):0n,date=row.at?new Date(row.at):undefined;
          return <details key={row.key} className="activity-trade"><summary className="activity-row">
            <strong data-side={row.kind}>{row.label}</strong><strong>{quantity?amountText(quantity,decimals,4)+' '+(row.market?.symbol??''):row.market?.symbol??'—'}</strong>
            <strong>{gross?ckbText(gross,4)+' CKB':'—'}</strong><span>{gross&&quantity?ckbText(gross*tokenScale(decimals)/quantity,8)+' CKB':'—'}</span>
            {date?<time dateTime={date.toISOString()}>{date.toLocaleString(locale,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time>:<span>—</span>}
            <span className={row.state==='confirmed'?'activity-confirmed':undefined}>{state(row.state)}</span><span className="activity-toggle" aria-hidden="true"/></summary>
            <dl className="activity-details"><div><dt>{t('Transaction','交易')}</dt><dd>{row.hash}</dd></div>{row.market&&<div><dt>{t('Market','市场')}</dt><dd>{row.market.name}</dd></div>}{row.released&&BigInt(row.released)>0n&&<div><dt>{t('CKB returned','退回 CKB')}</dt><dd>{ckbText(row.released,8)} CKB</dd></div>}</dl>
            <a className="activity-explorer" href={explorer(row.hash)} target="_blank" rel="noreferrer">{t('View on explorer','在浏览器中查看')}<ExternalIcon/></a></details>;
        })}</>}
    </section>
  </>;
}
