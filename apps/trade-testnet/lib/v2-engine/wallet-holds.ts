import {existsSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {pendingExchangeSpends} from './exchange-collectors.ts';
import {submittedFixedTradeFunding} from './fixed-trade-reservations.ts';
import type {FundedRpc} from './funded-order-recovery.ts';

/** Cells another transaction is already using. This service's exchange journal
 * covers its own submissions. The node's pool also covers other Brant services
 * and other apps, which share no database with this one. */
export async function walletHolds(rpc:FundedRpc,genesis:string,owner:string,journalPath?:string){
  const points=await pendingExchangeSpends(rpc);
  if(journalPath&&existsSync(journalPath)){
    const db=new DatabaseSync(journalPath,{readOnly:true});
    try{
      db.exec('PRAGMA busy_timeout=5000');
      for(const point of submittedFixedTradeFunding(db,genesis,owner))points.add(point);
    }finally{db.close();}
  }
  return points;
}
