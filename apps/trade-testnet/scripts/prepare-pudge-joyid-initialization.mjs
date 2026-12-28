import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {planPudgeJoyIdCandidateLaunch} from '../lib/v2-engine/atomic-launch-v2.ts';
import {verifyCodeDeployment} from '../lib/v2-engine/deployment-verification.ts';
import {pudgeJoyIdCandidateCodes as codes} from '../lib/v2-engine/pudge-joyid-candidate-codes.ts';
import {resolvePudgeJoyIdCandidate} from '../lib/v2-engine/pudge-joyid-candidate.ts';
import {PUDGE_GATE2_GENESIS,PUDGE_GATE2_XUDT_DEP} from '../lib/v2-engine/pudge-public-registry.ts';
import {readFundingCell} from '../lib/v2-engine/funding.ts';

const [,, publicationFile,publicationHash,proofBinary,out]=process.argv;
assert(publicationFile&&proofBinary&&out&&/^0x[0-9a-f]{64}$/.test(publicationHash));
const review=JSON.parse(readFileSync(publicationFile,'utf8'));
const published=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(review.transaction));
assert.equal(published.hash(),publicationHash);
assert.equal(review.genesis,PUDGE_GATE2_GENESIS);
const url='https://testnet.ckb.dev/';
const backup='https://testnet.ckbapp.dev/';
const client=new ccc.ClientPublicTestnet({url,fallbacks:[backup],timeout:12000});
const rpc=async(method,params=[])=>{
  let failure;
  for(const endpoint of [url,backup]){
    try{
      const res=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(12000)});
      assert(res.ok);
      const body=await res.json();
      if(body.error)throw Error(body.error.message);
      return body.result;
    }catch(error){failure=error;}
  }
  throw failure;
};
const names=['market','marker','custody','custodyMarker','initializer'];
const verified=await verifyCodeDeployment(rpc,published,review.genesis,names.map(name=>codes[name]));
const receipt=await rpc('get_transaction',[publicationHash]);
assert.equal(receipt.tx_status.block_hash,verified.blockHash);
const joyId=await resolvePudgeJoyIdCandidate(client);
assert(joyId.every(({dep,typeHash,dataHash},i)=>
  dep.outPoint.eq(review.joyId[i].outPoint)&&typeHash===review.joyId[i].typeHash&&dataHash===review.joyId[i].dataHash),'JoyID dependencies changed after publication');
const dependencies=Object.fromEntries(names.map((name,index)=>[name,{
  outPoint:{txHash:publicationHash,index:ccc.numToHex(index)},dataHash:codes[name],depType:'code',
}]));
dependencies.xudt={...PUDGE_GATE2_XUDT_DEP,dataHash:codes.xudt};
assert.equal(published.cellDeps.length,1);
const secp=published.cellDeps[0];
const known=await client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);
const [resolved]=await client.getCellDeps(known.cellDeps);
assert(secp.depType==='depGroup'&&resolved.outPoint.eq(secp.outPoint),'Secp dependency changed');
const secpData=await client.getCellLiveNoCache(secp.outPoint,true);
assert(secpData);
dependencies.secp={outPoint:{txHash:secp.outPoint.txHash,index:ccc.numToHex(secp.outPoint.index)},depType:'depGroup',dataHash:ccc.hashCkb(secpData.outputData)};
const owner=(await ccc.Address.fromString(review.funder,client)).script;
const anchor=await readFundingCell(rpc,{txHash:publicationHash,index:'0x5'},owner.hash());
assert.equal(anchor.capacity,BigInt(review.change));
const unit=100_000_000n;
const fee=1_000_000n;
const metadata={name:'Brant JoyID Qualification',ticker:'JQT'};
const plan=await planPudgeJoyIdCandidateLaunch(rpc,{
  publicQualification:true,genesis:review.genesis,metadata,anchor,funding:[],
  supply:1234n,base:3n*unit,step:2n*unit,quantity:7n,fee,dependencies,
  async proof(domain,owner_lock_hash,quantity,price){
    const request={domain,op:0,owners:[],updates:[{owner_lock_hash,balance:String(quantity),revision:'0',active:true}]};
    const proof=JSON.parse(execFileSync(proofBinary,['proof','-','-'],{encoding:'utf8',input:JSON.stringify(request)}));
    assert(proof.proof.old_root_verified&&proof.proof.new_root_verified);
    return {newRoot:proof.new_root,witness:ccc.hexFrom(ccc.bytesConcat(proof.contract_witness.hex,ccc.numLeToBytes(price,8)))};
  },
});
const transaction=await plan.prepare();
assert(transaction.estimateFee(await client.getFeeRate())<=fee,'Initialization fee is below current estimate');
const report={status:'unsigned-review',genesis:review.genesis,funder:review.funder,hash:transaction.hash(),fee,metadata,
  publication:{...verified,blockNumber:receipt.tx_status.block_number,receipt},anchor,dependencies,
  accounting:plan.accounting,scripts:plan.scripts,transaction:cccA.JsonRpcTransformers.transactionFrom(transaction)};
writeFileSync(out,JSON.stringify(report,(_,value)=>typeof value==='bigint'?String(value):value,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({publication:verified.hash,block:receipt.tx_status.block_number,hash:transaction.hash(),
  market:plan.scripts.market.hash(),change:ccc.fixedPointToString(plan.accounting.change),out}));
