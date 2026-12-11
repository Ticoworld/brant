// Read-only Pudge benchmark through a running local Brant server. The result
// measures an unsigned executable review and never requests wallet approval.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {ccc} from '@ckb-ccc/core';
import {prepareLocalReview} from '../lib/v2-engine/local-review.ts';
const base=process.env.BRANT_TP03_BENCH_ORIGIN||'http://127.0.0.1:3000';
const origin=new URL(base);
assert.equal(origin.protocol,'http:');
assert(['127.0.0.1','localhost','[::1]'].includes(origin.hostname));
const nativeFetch=fetch, timings:number[]=[], samples:{ms:number}[]=[];
globalThis.fetch=async(url,init)=>{
 const headers=new Headers(init?.headers);
 headers.set('origin',origin.origin);
 headers.set('sec-fetch-site','same-origin');
 return nativeFetch(new URL(String(url),base),{...init,headers,signal:init?.signal??AbortSignal.timeout(150_000)});
};
const rpc=async(method:string,params:unknown[])=>{const r=await fetch('/api/v2/pudge-rpc',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({method,params})});const j=await r.json(); if(!r.ok||j.error)throw Error(JSON.stringify(j));return j.result;};
const get=async(url:string)=>{const start=performance.now();const r=await fetch(url);const body=await r.json(); assert(r.ok,JSON.stringify(body));return {body,ms:Math.round(performance.now()-start),state:r.headers.get('x-roveko-state')};};
const start=performance.now();
const firstDisplay=await get('/api/markets?display=1');
const first=await get('/api/v2/pudge-proof');
console.log('readiness initial',first);
let ready=first;
for(let i=0;i<110&&ready.body.status!=='ready';i++){
 await delay(1500);
 ready=await get('/api/v2/pudge-proof');
 if(i%5===0||ready.body.status==='ready')console.log('readiness',ready.body.status,Math.round(performance.now()-start));
}
assert.equal(ready.body.status,'ready');
const readinessMs=Math.round(performance.now()-start);
const market=(await get('/api/markets')).body;
const owner=market.manifest.journal.owner;
const init=await rpc('get_transaction',[market.manifest.initializationTransactionHash]);
const lock=init.transaction.outputs[4].lock;
const script=ccc.Script.from({codeHash:lock.code_hash,hashType:lock.hash_type,args:lock.args});
assert.equal(script.hash(),owner);
const cost=BigInt(market.curve.base)+BigInt(market.curve.step)*BigInt(market.curve.sold);
let hint:Parameters<typeof prepareLocalReview>[7];
if(process.env.BRANT_TP03_BENCH_FUNDING_HINT==='1'){
 const review=await prepareLocalReview(rpc,market.manifest,owner,'buy',1n,script,undefined,undefined,cost);
 hint={...review.inputs[4].outPoint,owner,genesis:market.genesis};
}
for(let i=0;i<(hint?11:12);i++){
 const display=await get('/api/markets?display=1');
 assert.equal(display.state,'display-snapshot');
 timings.push(display.ms);
 const stages:Record<string,number>={};const t=performance.now();
 const result=await prepareLocalReview(rpc,market.manifest,owner,'buy',1n,script,(k,v)=>stages[k]=Math.round(v),hint,cost);
 assert.equal(result.amount,cost);
 const sample={ms:Math.round(performance.now()-t),...stages};
 samples.push(sample);console.log('sample',i,JSON.stringify(sample),display.ms);
}
const percentile=(xs:number[],p:number)=>[...xs].sort((a,b)=>a-b)[Math.ceil(xs.length*p)-1];
const result={firstDisplayMs:firstDisplay.ms,readinessMs,fundingHint:!!hint,series_ms:Math.round(performance.now()-start),identity:ready.body.identity,display:timings,quote:samples,displayP50:percentile(timings,.5),displayP95:percentile(timings,.95),quoteP50:percentile(samples.map(x=>x.ms),.5),quoteP95:percentile(samples.map(x=>x.ms),.95)};
if(process.env.TP03_SAMPLE)fs.writeFileSync(process.env.TP03_SAMPLE,JSON.stringify(result,null,2),{flag:'wx'});
console.log(result);
