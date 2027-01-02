import {DatabaseSync} from 'node:sqlite';
import {exchangeMode,pudgeExchangeUiConfig} from '../../lib/v2-engine/exchange-server';
import {PUDGE_GATE2_GENESIS} from '../../lib/v2-engine/pudge-public-registry';
import type {ExchangeMarket} from '../../lib/v2-engine/exchange-catalog';
import ExchangeTrade from './exchange/ExchangeTrade';
import ExchangePortfolio from './exchange/ExchangePortfolio';
import ExchangeActivity from './exchange/ExchangeActivity';
import CommunityScreen from './exchange/CommunityScreen';
import {CreateToken,ImportToken} from './exchange/LaunchForms';
import './launch.css';
import './portfolio.css';
import './activity.css';
import './phase2.css';

export function phase2Catalog(id?:string):ExchangeMarket[] {
  const file=process.env.BRANT_P24_JOURNAL;
  if(exchangeMode()!=='pudge'||!file)return [];
  let db:DatabaseSync|undefined;
  try {
    db=new DatabaseSync(file,{readOnly:true});
    const rows=db.prepare(`SELECT c.entry FROM phase23_catalog c LEFT JOIN phase23_review r ON c.publication=r.id
      WHERE c.genesis=? AND (? IS NULL OR c.id=?) AND (c.publication IS NULL OR r.state='confirmed') ORDER BY c.rowid DESC`)
      .all(PUDGE_GATE2_GENESIS,id??null,id??null);
    return rows.map(row=>JSON.parse(String(row.entry)) as ExchangeMarket);
  } catch (error) {
    if(/no such table|unable to open database file/i.test(String(error)))return [];
    throw error;
  } finally {db?.close();}
}
export function phase2Market(id:string):ExchangeMarket|undefined{return phase2Catalog(id)[0];}

type Surface={surface:'trade';market:ExchangeMarket}|{surface:'portfolio';manage?:string;asset?:string;earlier?:React.ReactNode}
  |{surface:'activity'|'community'|'launch'|'import'};

/** Give a product screen the verified exchange configuration it signs against. */
export async function Phase2Surface(props:Surface){
  if(exchangeMode()!=='pudge')return null;
  const config=await pudgeExchangeUiConfig().catch(()=>undefined);
  if(!config)return <p className="b-banner" data-tone="warn" role="status">Trading data is temporarily unavailable. Try again shortly. · 交易数据暂不可用，请稍后重试。</p>;
  switch(props.surface){
    case 'trade':return <ExchangeTrade {...config} market={props.market}/>;
    case 'portfolio':return <ExchangePortfolio {...config} catalog={phase2Catalog()} manage={props.manage} asset={props.asset} earlier={props.earlier}/>;
    case 'activity':return <ExchangeActivity {...config} catalog={phase2Catalog()}/>;
    case 'community':return <CommunityScreen {...config} catalog={phase2Catalog()}/>;
    case 'launch':return <CreateToken {...config}/>;
    case 'import':return <ImportToken {...config}/>;
  }
}
