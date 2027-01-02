import {directExchangeReceipt} from './exchange-direct-receipt.ts';
import type {FundedRpc} from './funded-order-recovery.ts';

/** Reads that can find which transaction spent a cell. */
const historyRpc:FundedRpc=async(method,params=[])=>{
  const response=await fetch('/api/exchange/rpc',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),cache:'no-store',signal:AbortSignal.timeout(15000)});
  const reply=response.ok?await response.json():null;
  if(!reply||reply.error)throw Error('Transaction history is unavailable');
  return reply.result;
};

/** Returns the committed transaction that spent one of this attempt's inputs.
 * Then the attempt can never settle and its record can be retired. A missing,
 * delayed or reorganized history is not proof, so the record stays. */
export async function supersededBy(attempt:{genesis:string;txHash:string;transaction:unknown},rpc:FundedRpc=historyRpc){
  const {inputs}=attempt.transaction as {inputs:{previous_output:{tx_hash:string;index:string}}[]};
  try{
    const result=await directExchangeReceipt(rpc,attempt.genesis,attempt.txHash,inputs);
    return result.state==='competing-spend'?result.receipt:undefined;
  }catch{return undefined;}
}

/** Keep the signed attempt for the record and free the wallet for a new one. */
export function retireSuperseded(storage:Pick<Storage,'getItem'|'setItem'|'removeItem'>,key:string,raw:string){
  if(storage.getItem(key)!==raw)return false;
  storage.setItem(key+':superseded',raw);
  storage.removeItem(key);
  storage.removeItem(key+':submitted');
  return true;
}
