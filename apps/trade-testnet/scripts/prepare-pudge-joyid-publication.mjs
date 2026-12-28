import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {prepareCodeDeployment} from '../lib/v2-engine/deployment.ts';
import {discoverLaunchFunding} from '../lib/v2-engine/multi-funding.ts';
import {PUDGE_GATE2_ANCHOR,PUDGE_GATE2_GENESIS,PUDGE_GATE2_XUDT_DEP} from '../lib/v2-engine/pudge-public-registry.ts';
import {resolvePudgeJoyIdCandidate} from '../lib/v2-engine/pudge-joyid-candidate.ts';
import {pudgeJoyIdCandidateCodes} from '../lib/v2-engine/pudge-joyid-candidate-codes.ts';

const [, , build,address,out]=process.argv;
assert(build&&address&&out,'Expected <build directory> <disposable Pudge funding address> <new review JSON>');
const endpoint='https://testnet.ckb.dev/';
const client=new ccc.ClientPublicTestnet({url:endpoint,fallbacks:[]});
const owner=await ccc.Address.fromString(address,client);
const secp=await client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);
assert(owner.prefix==='ckt'&&owner.script.codeHash===secp.codeHash&&owner.script.hashType==='type'&&/^0x[0-9a-f]{40}$/.test(owner.script.args),'Expected a standard secp Pudge funding address');
const files=[['market','market_smt'],['marker','marker_candidate'],['custody','custody_smt'],['custodyMarker','custody_marker'],['initializer','atomic_initializer']];
const binaries=files.map(([key,name])=>{
  const bytes=readFileSync(join(build,name));
  return {name,data:ccc.hexFrom(bytes),expectedDataHash:pudgeJoyIdCandidateCodes[key],
    byteLength:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),capacity:BigInt(bytes.length+61)*100_000_000n};
});
const rpc=async(method,params=[])=>{
  const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error('Pudge RPC unavailable');
  const {result,error}=await response.json();
  if(error)throw Error(JSON.stringify(error));
  return result;
};
const [joyId,[secpDep],feeRate,total]=await Promise.all([
  resolvePudgeJoyIdCandidate(client),client.getCellDeps(secp.cellDeps),client.getFeeRate(),client.getBalanceSingle(owner.script),
]);
const knownXudt=ccc.OutPoint.from(PUDGE_GATE2_XUDT_DEP.outPoint);
const [xudt,xudtReceipt]=await Promise.all([client.getCellLiveNoCache(knownXudt,true),client.getTransaction(knownXudt.txHash)]);
assert(xudt&&ccc.hashCkb(xudt.outputData)===pudgeJoyIdCandidateCodes.xudt&&xudtReceipt?.status==='committed' &&
  (await client.getHeaderByNumberNoCache(xudtReceipt.blockNumber))?.hash===xudtReceipt.blockHash,'Pinned xUDT is unavailable');
assert(secpDep?.depType==='depGroup'&&await client.getCellLiveNoCache(secpDep.outPoint,true),'Pudge standard secp dependency is unavailable');
const capacity=binaries.reduce((sum,output)=>sum+output.capacity,0n);
const changeFloor=61n*100_000_000n;
const sample=prepareCodeDeployment(binaries,[{outPoint:{txHash:'0x'+'ff'.repeat(32),index:'0x0'},
  capacity:capacity+changeFloor+100_000_000n,lock:owner.script,data:'0x'}],owner.script,secpDep,feeRate);
assert(sample.status==='review');
const summary={
  checkedAt:new Date().toISOString(),genesis:PUDGE_GATE2_GENESIS,funder:owner.toString(),balance:total,feeRate,
  codeCapacity:capacity,changeFloor,oneInputFeeEstimate:sample.fee,oneInputMinimum:capacity+changeFloor+sample.fee,
  outputs:binaries.map(({data,...metadata})=>metadata),joyId:joyId.map(({dep,typeHash,dataHash})=>({typeHash,dataHash,outPoint:dep.outPoint})),
  xudt:{outPoint:knownXudt,dataHash:pudgeJoyIdCandidateCodes.xudt},
};
let result={...summary,status:'insufficient-funding',requiredAboveBalance:summary.oneInputMinimum-total};
if(total>=summary.oneInputMinimum){
  const protectedPoints=[PUDGE_GATE2_ANCHOR.txHash+':'+BigInt(PUDGE_GATE2_ANCHOR.index)];
  const cells=await discoverLaunchFunding(rpc,owner.script,summary.oneInputMinimum,protectedPoints);
  // The publication account is disposable. Reject cellbase inputs rather than
  // signing a review whose maturity would depend on when the owner submits.
  for(const cell of cells){
    const tx=await client.getTransaction(cell.outPoint.txHash);
    assert(tx?.status==='committed'&&tx.blockNumber!==undefined&&
      (await client.getHeaderByNumberNoCache(tx.blockNumber))?.hash===tx.blockHash&&
      tx.transaction.inputs.every(input=>input.previousOutput.txHash!=='0x'+'00'.repeat(32)),'Ineligible publication input');
  }
  const prepared=prepareCodeDeployment(binaries,cells,owner.script,secpDep,feeRate,protectedPoints);
  assert(prepared.status==='review','Eligible capacity is insufficient for actual fee and change');
  result={...summary,status:'unsigned-review',hash:prepared.hash,fee:prepared.fee,change:prepared.change,
    size:prepared.size,selected:prepared.selected,transaction:cccA.JsonRpcTransformers.transactionFrom(prepared.transaction)};
}
const json=JSON.stringify(result,(_,value)=>typeof value==='bigint'?String(value):value,2)+'\n';
writeFileSync(out,json,{flag:'wx'});
console.log(result.status,out);
// This CLI deliberately has no wallet signer or transaction submitter.
