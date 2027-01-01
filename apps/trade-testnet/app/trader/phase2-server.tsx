import { exchangeMode, openExchange } from '../../lib/v2-engine/exchange-server';
import { DatabaseSync } from 'node:sqlite';
import { PUDGE_GATE2_GENESIS } from '../../lib/v2-engine/pudge-public-registry';
import ExchangeApp, { type ExchangeSurface } from '../exchange/exchange-app';
import type { ExchangeMarket } from '../../lib/v2-engine/exchange-catalog';
import './phase2.css';

export async function phase2Market(id: string) {
  const file=process.env.BRANT_P24_JOURNAL;
  if(exchangeMode()!=='pudge'||!file)return;
  let db:DatabaseSync|undefined;
  try {
    db=new DatabaseSync(file,{readOnly:true});
    const row=db.prepare(`SELECT c.entry FROM phase23_catalog c LEFT JOIN phase23_review r ON c.publication=r.id
      WHERE c.genesis=? AND c.id=? AND (c.publication IS NULL OR r.state='confirmed')`).get(PUDGE_GATE2_GENESIS,id);
    return row?JSON.parse(String(row.entry)) as ExchangeMarket:undefined;
  } catch (error) {
    if(/no such table|unable to open database file/i.test(String(error)))return;
    throw error;
  } finally {db?.close();}
}

export async function Phase2Surface({ surface, market }: { surface: ExchangeSurface; market?: ExchangeMarket }) {
  if (exchangeMode() !== 'pudge') return null;
  try {
    const {manifest,directRpc,preparationOnly}=await openExchange();
    return <ExchangeApp manifest={manifest} directRpc={directRpc} preparationOnly={preparationOnly}
      fixtureEnabled={false} surface={surface} initialMarket={market}/>;
  } catch {
    return <p role="status">Pudge exchange data is temporarily unavailable. · Pudge 交易数据暂不可用。</p>;
  }
}
