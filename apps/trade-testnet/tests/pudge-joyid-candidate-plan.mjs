import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {planAtomicLaunchV2,planPudgeJoyIdCandidateLaunch} from '../lib/v2-engine/atomic-launch-v2.ts';
import {pudgeJoyIdCandidateCodes} from '../lib/v2-engine/pudge-joyid-candidate-codes.ts';
import {PUDGE_GATE2_GENESIS} from '../lib/v2-engine/pudge-public-registry.ts';

const [, , build,xudt]=process.argv;
assert(build&&xudt,'Expected the public candidate build directory and pinned xUDT executable');
const files={market:'market_smt',marker:'marker_candidate',custody:'custody_smt',custodyMarker:'custody_marker',initializer:'atomic_initializer'};
const cellData=Object.fromEntries(Object.entries(files).map(([name,file])=>[name,ccc.hexFrom(readFileSync(join(build,file)))]));
cellData.xudt=ccc.hexFrom(readFileSync(xudt));
cellData.secp='0x01';
const hashFor = index => '0x'+index.toString(16).padStart(64,'0');
const cells=new Map();
const dependencies=Object.fromEntries(Object.entries(cellData).map(([name,content],index)=>{
  const dataHash=ccc.hashCkb(content),txHash=hashFor(index+1);
  if(name!=='secp')assert.equal(dataHash,pudgeJoyIdCandidateCodes[name]);
  cells.set(txHash,{status:'live',cell:{data:{content}}});
  return [name,{outPoint:{txHash,index:'0x0'},dataHash,depType:name==='secp'?'depGroup':'code'}];
}));
const owner={codeHash:'0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8',hashType:'type',args:'0x'+'12'.repeat(20)};
const anchor={outPoint:{txHash:hashFor(100),index:'0x0'},capacity:1600n*100_000_000n,lock:owner,data:'0x'};
cells.set(anchor.outPoint.txHash,{status:'live',cell:{output:{capacity:ccc.numToHex(anchor.capacity),lock:owner},data:{content:'0x'}}});
const rpc=async(method,args)=>{
  if(method==='get_block_hash')return PUDGE_GATE2_GENESIS;
  assert.equal(method,'get_live_cell');
  return cells.get(args[0].tx_hash);
};
const request={
  publicQualification:true,genesis:PUDGE_GATE2_GENESIS,anchor,funding:[],dependencies,
  metadata:{name:'JoyID qualification fixture',ticker:'JQT'},supply:1234n,quantity:7n,
  base:300_000_000n,step:200_000_000n,fee:1_000_000n,
  // This unit test targets the launch planner's identity gates. The native
  // lifecycle executes the actual SMT proof and contract authorization.
  proof:async()=>({witness:'0x01',newRoot:hashFor(101)}),
};
await assert.rejects(planAtomicLaunchV2(rpc,request),/Unqualified atomic dependency/);
await assert.rejects(planPudgeJoyIdCandidateLaunch(rpc,{...request,publicQualification:undefined}),/profile is unavailable/);
const plan=await planPudgeJoyIdCandidateLaunch(rpc,request);
assert.equal(plan.scripts.market.codeHash,pudgeJoyIdCandidateCodes.market);
assert.equal(plan.scripts.issuer.codeHash,pudgeJoyIdCandidateCodes.initializer);
assert.equal((await plan.prepare()).hash(),plan.transaction.hash());
cells.set(dependencies.custody.outPoint.txHash,{status:'live',cell:{data:{content:'0x00'}}});
await assert.rejects(plan.prepare(),/dependency unavailable or changed/);
console.log('Public candidate launch pins verified. Default planner and changed live dependency both rejected.');
