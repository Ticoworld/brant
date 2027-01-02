// Collecting everything must return the whole community deposit, including the community record.
import assert from 'node:assert/strict';
import {ccc} from '@ckb-ccc/core';
import {collectorLock} from '../lib/v2-engine/fee-collector.ts';
import {prepareExchangeOperation} from '../lib/v2-engine/exchange-operations.ts';
import type {ExchangeManifest} from '../lib/v2-engine/exchange-manifest.ts';
const unit=100_000_000n,h=(n:number)=>'0x'+n.toString(16).padStart(64,'0'),pin=(n:number)=>({codeHash:h(n),outPoint:{txHash:h(n),index:'0x0'}});
const secp='0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8';
const wallet=(n:number)=>ccc.Script.from({codeHash:secp,hashType:'type',args:'0x'+n.toString(16).padStart(40,'0')});
const house=wallet(1),owner=wallet(2),hash=owner.hash();
const manifest={chain:'ckb_testnet',genesis:h(9),codes:{collector:pin(3),community:pin(4)},tokens:[],wallets:{secp:pin(5),omni:pin(6),joy:[pin(7)]},
  feePolicy:{platform:house.hash(),rateBps:30,communityBps:2000}} as unknown as ExchangeManifest;
const raw=(s:ccc.Script)=>({code_hash:s.codeHash,hash_type:s.hashType,args:s.args});
type Cell={id:number;capacity:bigint;lock:ccc.Script;type?:ccc.Script;data:string};
const record:Cell={id:20,capacity:190n*unit,lock:owner,data:hash,type:ccc.Script.from({codeHash:h(4),hashType:'data1',args:hash+h(77).slice(2)})};
const collector=(id:number,extra:bigint):Cell=>({id,capacity:106n*unit+extra,lock:collectorLock(h(3),hash,h(id)),data:'0x'});
const money:Cell={id:30,capacity:500n*unit,lock:owner,data:'0x'};
const view=(c:Cell)=>({out_point:{tx_hash:h(c.id),index:'0x0'},output:{capacity:ccc.numToHex(c.capacity),lock:raw(c.lock),type:c.type?raw(c.type):null},output_data:c.data});
const node=(cells:Cell[])=>async(method:string,params:any[]=[]):Promise<any>=>{
  if(method==='get_block_hash')return params[0]==='0x0'?h(9):h(50);
  if(method==='get_tip_header')return {hash:h(50),number:'0x64'};
  if(method==='get_indexer_tip')return {block_hash:h(50),block_number:'0x64'};
  if(method==='get_raw_tx_pool')return {pending:[],proposed:[]};
  if(method==='tx_pool_info')return {min_fee_rate:'0x3e8',tx_size_limit:'0x7d000'};
  if(method==='get_consensus')return {max_block_bytes:'0x91c08'};
  if(method==='get_live_cell'){const c=cells.find(c=>h(c.id)===params[0].tx_hash);return c?{status:'live',block_hash:h(50),cell:{output:view(c).output,data:{content:c.data}}}:{status:'unknown'};}
  if(method==='get_cells'){
    const [query,,,cursor]=params,{script,filter}=query;if(cursor)return {objects:[],last_cursor:cursor};
    const found=cells.filter(c=>c.lock.codeHash===script.code_hash&&c.lock.args.startsWith(script.args)&&
      (!filter?.script||c.type?.codeHash===filter.script.code_hash&&c.type!.args.startsWith(filter.script.args)));
    return {objects:found.map(view),last_cursor:'0x01'};
  }
  throw Error('Unexpected '+method);
};
const claim=(cells:Cell[],shards:{txHash:string;index:string}[]=[])=>prepareExchangeOperation(node(cells),manifest,{action:'claim',shards},
  {owner,walletBlocked:new Set(),collectorBlocked:new Set()});
const ids=(r:Awaited<ReturnType<typeof claim>>)=>r.review.tx.inputs.map(i=>Number(BigInt(i.previousOutput.txHash)));

const all=await claim([collector(10,7n),record,money]);
assert.deepEqual(ids(all),[10,30,20],'collector, then the signing cell, then the record');
assert.equal(all.review.walletIndex,1);
assert.equal(all.released,296n*unit+7n);
assert.equal(all.review.tx.outputs.length,1);
assert(all.review.tx.outputs[0].lock.eq(owner)&&!all.review.tx.outputs[0].type);
assert.equal(all.review.tx.outputs[0].capacity,796n*unit+7n-all.review.fee);
assert(all.review.tx.cellDeps.some(dep=>dep.outPoint.txHash===h(4)),'the community contract is a dependency');

// A record left behind by an earlier collection can still be closed on its own.
const left=await claim([record,money]);
assert.deepEqual(ids(left),[30,20]);assert.equal(left.review.walletIndex,0);assert.equal(left.released,190n*unit);assert.equal(left.collectorClaims,0n);
// Naming one collector keeps the community open.
const one=await claim([collector(10,0n),collector(11,0n),record,money],[{txHash:h(10),index:'0x0'}]);
assert.deepEqual(ids(one),[10,30]);
await assert.rejects(()=>claim([money]),/no longer live/);
console.log('Community close returns the whole deposit');
