import {configuredAtomicDatabase,readFundingReservations} from '../../../../lib/v2-engine/atomic-launch-delivery';
import {marketNetwork} from '../../../../lib/v2-engine/market-network-server';
import {exchangeMode,publicPudgeNode} from '../../../../lib/v2-engine/exchange-server';
import {walletHolds} from '../../../../lib/v2-engine/wallet-holds';
import {PUDGE_GATE2_GENESIS} from '../../../../lib/v2-engine/pudge-public-registry';

export const runtime='nodejs';
const hash=/^0x[0-9a-f]{64}$/;
const headers={'Cache-Control':'no-store'};

async function isolatedNode(method:string,params:unknown[]=[]){
 const response=await fetch(marketNetwork().endpoint,{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),cache:'no-store',signal:AbortSignal.timeout(8000)});
 const reply=await response.json();
 if(!response.ok||reply.error)throw Error(`${method} failed`);
 return reply.result;
}

export async function POST(request:Request){
 const requestId=crypto.randomUUID();
 const failure=(status:number,code:string)=>Response.json({code,requestId},{status,headers});
 const domain=process.env.RAILWAY_PUBLIC_DOMAIN;
 const expected=domain?`https://${domain}`:new URL(request.url).origin;
 const site=request.headers.get('sec-fetch-site');
 if(request.headers.get('origin')!==expected||(site&&site!=='same-origin'))return failure(403,'reservation_origin_denied');
 if(request.headers.get('content-type')?.split(';')[0]!=='application/json')return failure(415,'reservation_json_required');
 const timeout=setTimeout(()=>void reader?.cancel().catch(()=>{}),3000);
 const reader=request.body?.getReader();
 let body:unknown;
 try{
  if(!reader)return failure(400,'reservation_invalid_request');
  const decoder=new TextDecoder('utf-8',{fatal:true});
  let raw='',size=0;
  while(true){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>512)return failure(413,'reservation_request_too_large');
   raw+=decoder.decode(value,{stream:true});
  }
  body=JSON.parse(raw+decoder.decode());
 }catch{return failure(400,'reservation_invalid_request');}
 finally{clearTimeout(timeout);void reader?.cancel().catch(()=>{});}
 const {owner,genesis}=(body??{}) as {owner?:unknown;genesis?:unknown};
 if(typeof owner!=='string'||!hash.test(owner)||typeof genesis!=='string'||!hash.test(genesis))return failure(400,'reservation_invalid_identity');
 if(genesis!==marketNetwork().genesis)return failure(409,'reservation_network_mismatch');
 try{
  const held=await walletHolds(genesis===PUDGE_GATE2_GENESIS?publicPudgeNode:isolatedNode,genesis,owner,
   exchangeMode()==='pudge'?process.env.BRANT_P24_JOURNAL:undefined);
  for(const point of readFundingReservations(configuredAtomicDatabase(),genesis,owner))held.add(point);
  return Response.json({genesis,owner,points:[...held]},{headers});
 }catch(error){
  console.error('Funding reservation read failed',{requestId,error});
  return failure(503,'reservation_store_unavailable');
 }
}
