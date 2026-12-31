import {configuredAtomicDatabase} from '../../../lib/v2-engine/atomic-launch-delivery';
import {marketNetwork} from '../../../lib/v2-engine/market-network-server';
import {exchangeMode,openExchange,withExchangeJournal} from '../../../lib/v2-engine/exchange-server';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'no-store'};

export async function GET(){
 let check='reservation_db';
 try{
  if(exchangeMode()==='pudge'){
   check='phase2_runtime';
   const exchange=await openExchange();
   await withExchangeJournal(exchange,(_,db)=>{db.prepare('SELECT 1 FROM phase23_review LIMIT 1').get();});
   check='chain_rpc';
   if(await exchange.rpc('get_block_hash',['0x0'])!==exchange.manifest.genesis)throw Error('Chain genesis check failed');
   return Response.json({status:'ok',network:'pudge',journal:'available'},{headers});
  }
  if(process.env.BRANT_LAUNCH_SQLITE_PATH||process.env.BRANT_JQT_PREVIEW==='1'){
   const db=configuredAtomicDatabase();
   db.exec('BEGIN IMMEDIATE');
   try{db.prepare('SELECT point FROM atomic_launch_funding LIMIT 1').get();}
   finally{db.exec('ROLLBACK');}
  }
  check='chain_rpc';
  const network=marketNetwork();
  const response=await fetch(network.endpoint,{method:'POST',headers:{'content-type':'application/json'},cache:'no-store',
   signal:AbortSignal.timeout(5000),body:JSON.stringify({jsonrpc:'2.0',id:1,method:'get_block_hash',params:['0x0']})});
  if(!response.ok||(await response.json()).result!==network.genesis)throw Error('Chain genesis check failed');
  return Response.json({status:'ok'},{headers});
 }catch(error){
  const requestId=crypto.randomUUID();
  console.error('Brant readiness check failed',{check,requestId,error});
  return Response.json({status:'unavailable',check,requestId},{status:503,headers});
 }
}
