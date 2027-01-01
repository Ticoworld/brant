import { exchangeMode, pudgeExchangeUiConfig } from '../../lib/v2-engine/exchange-server';
import { DatabaseSync } from 'node:sqlite';
import { PUDGE_GATE2_GENESIS } from '../../lib/v2-engine/pudge-public-registry';
import ExchangeApp, { type ExchangeSurface } from '../exchange/exchange-app';
import type { ExchangeMarket } from '../../lib/v2-engine/exchange-catalog';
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

export function phase2Market(id:string){return phase2Catalog(id)[0];}

export async function Phase2Surface({ surface, market,asset }: { surface: ExchangeSurface; market?: ExchangeMarket; asset?:string }) {
  if (exchangeMode() !== 'pudge') return null;
  try {
    const {manifest,directRpc,preparationOnly}=await pudgeExchangeUiConfig();
    const catalog=["holdings","maker","recovery","community"].includes(surface)?phase2Catalog():undefined;
    return <ExchangeApp manifest={manifest} directRpc={directRpc} preparationOnly={preparationOnly}
      fixtureEnabled={false} surface={surface} initialMarket={market??catalog?.find(item=>item.id===asset)} initialCatalog={catalog}/>;
  } catch {
    return <p role="status">Pudge exchange data is temporarily unavailable. · Pudge 交易数据暂不可用。</p>;
  }
}
