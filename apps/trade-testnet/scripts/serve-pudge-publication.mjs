import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {verifyInitializationSignature} from '../lib/v2-engine/initialization-signature.ts';
import {verifyInitializationLive} from '../lib/v2-engine/initialization-live.ts';
import {verifyCodeDeployment} from '../lib/v2-engine/deployment-verification.ts';
import {resolvePudgeJoyIdCandidate} from '../lib/v2-engine/pudge-joyid-candidate.ts';
import {pudgeJoyIdCandidateCodes} from '../lib/v2-engine/pudge-joyid-candidate-codes.ts';
import {PUDGE_GATE2_GENESIS,PUDGE_GATE2_XUDT_DEP} from '../lib/v2-engine/pudge-public-registry.ts';

const [,, directory,file,approved,port='3166',initializationDigest]=process.argv;
assert(directory&&file&&/^0x[0-9a-f]{64}$/.test(approved)&&/^\d{4,5}$/.test(port)&&Number(port)<=65535);
const bytes=readFileSync(file);
const review=JSON.parse(bytes.toString('utf8'));
const initialization=Boolean(initializationDigest);
if(initialization)assert.equal(createHash('sha256').update(bytes).digest('hex'),initializationDigest,'Approved initialization review changed');
const parse=raw=>ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(raw));
const tx=parse(review.transaction);
assert.equal(review.hash,approved);
assert.equal(tx.hash(),approved);
assert.equal(review.genesis,PUDGE_GATE2_GENESIS);
assert.equal(review.status,'unsigned-review');
const endpoint=process.env.BRANT_PUDGE_PUBLICATION_RPC||'https://testnet.ckb.dev/';
assert(['https://testnet.ckb.dev/','https://testnet.ckbapp.dev/'].includes(endpoint),'Unsupported Pudge RPC endpoint');
const backup=endpoint==='https://testnet.ckb.dev/'?'https://testnet.ckbapp.dev/':'https://testnet.ckb.dev/';
const client=new ccc.ClientPublicTestnet({url:endpoint,fallbacks:[backup],timeout:18000});
const owner=(await ccc.Address.fromString(review.funder,client)).script;
const codeKeys=['market','marker','custody','custodyMarker','initializer'];
const origin='http://127.0.0.1:'+port;
const operation=initialization?'initialization':'publication';
const attempted=join(directory,operation+'-attempt.json');
const rpc=async(method,params=[])=>{
  const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(20000)});
  assert(response.ok,'Pudge RPC failed');
  const {result,error}=await response.json();
  if(error)throw Error(error.message);
  return result;
};
async function fresh(){
  assert.equal(await rpc('get_block_hash',['0x0']),review.genesis);
  assert.equal(tx.hash(),approved);
  if(initialization){
    const {anchor,dependencies,publication,accounting}=review;
    const prior=parse(publication.receipt.transaction);
    const result=await verifyCodeDeployment(rpc,prior,review.genesis,codeKeys.map(key=>pudgeJoyIdCandidateCodes[key]));
    assert.equal(result.hash,publication.hash);
    assert.equal(result.blockHash,publication.blockHash);
    const funding={...anchor,capacity:BigInt(anchor.capacity)};
    assert(tx.inputs.length===1&&tx.inputs[0].previousOutput.eq(anchor.outPoint)&&
      tx.outputs[4].lock.eq(owner)&&ccc.Script.from(anchor.lock).eq(owner),'Initialization funding or change changed');
    const joy=await resolvePudgeJoyIdCandidate(client);
    assert(joy.length===5,'JoyID dependencies unavailable');
    await verifyInitializationLive(rpc,review.genesis,[funding],Object.values(dependencies));
    const fee=BigInt(review.fee);
    assert.equal(funding.capacity-tx.outputs.reduce((sum,output)=>sum+output.capacity,0n),fee);
    assert.equal(tx.outputs[4].capacity,BigInt(accounting.change));
    assert(tx.estimateFee(await client.getFeeRate())<=fee,'Approved initialization fee is below current estimate');
    return;
  }
  assert.equal(tx.inputs.length,review.selected.length);
  assert.equal(tx.outputs.length,6);
  const secp=await client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);
  assert(owner.hashType==='type'&&owner.codeHash===secp.codeHash&&/^0x[0-9a-f]{40}$/.test(owner.args));
  const [resolved]=await client.getCellDeps(secp.cellDeps);
  const [dep]=tx.cellDeps;
  assert(tx.cellDeps.length===1&&dep.depType==='depGroup'&&resolved.depType==='depGroup'&&dep.outPoint.eq(resolved.outPoint),'Secp dependency changed');
  const xudtPoint=ccc.OutPoint.from(PUDGE_GATE2_XUDT_DEP.outPoint);
  const [joy,xudt,group,rows]=await Promise.all([
    resolvePudgeJoyIdCandidate(client),client.getCellLiveNoCache(xudtPoint,true),
    client.getCellLiveNoCache(dep.outPoint,true),
    Promise.all(tx.inputs.map(input=>client.getCellLiveNoCache(input.previousOutput,true))),
  ]);
  assert(xudt&&ccc.hashCkb(xudt.outputData)===pudgeJoyIdCandidateCodes.xudt&&group,'A code dependency is unavailable');
  const members=Buffer.from(ccc.bytesFrom(group.outputData));
  assert(members.length>=40&&(members.length-4)%36===0&&members.readUInt32LE(0)===(members.length-4)/36,'Invalid secp dep group');
  await Promise.all(Array.from({length:(members.length-4)/36},async(_,index)=>{
    const i=4+36*index;
    const point={txHash:ccc.hexFrom(members.subarray(i,i+32)),index:BigInt(members.readUInt32LE(i+32))};
    assert(await client.getCellLiveNoCache(point,true),'Secp dependency member is no longer live');
  }));
  assert(joy.length===review.joyId.length&&joy.every(({dep,typeHash,dataHash},i)=>{
    const pin=review.joyId[i];
    return dep.outPoint.eq(pin.outPoint)&&typeHash===pin.typeHash&&dataHash===pin.dataHash;
  }),'Reviewed JoyID dependencies changed');
  let total=0n;
  for(const [i,row] of rows.entries()){
    const input=review.selected[i];
    assert(row&&row.cellOutput.lock.eq(owner)&&!row.cellOutput.type&&row.outputData==='0x'&&
      row.cellOutput.capacity===BigInt(input.capacity)&&tx.inputs[i].previousOutput.eq(input.outPoint),'Reviewed funding input changed');
    total+=row.cellOutput.capacity;
  }
  for(const [i,output] of tx.outputs.entries()){
    assert(output.lock.eq(owner)&&!output.type,'Output owner or type changed');
    if(i===5){assert(output.capacity===BigInt(review.change)&&tx.outputsData[i]==='0x');continue;}
    const bytes=ccc.bytesFrom(tx.outputsData[i]);
    assert(output.capacity===BigInt(review.outputs[i].capacity)&&
      ccc.hashCkb(bytes)===pudgeJoyIdCandidateCodes[codeKeys[i]]&&
      createHash('sha256').update(bytes).digest('hex')===review.outputs[i].sha256,'Binary or output capacity changed');
  }
  const fee=BigInt(review.fee);
  assert(total-tx.outputs.reduce((sum,output)=>sum+output.capacity,0n)===fee&&tx.estimateFee(BigInt(review.feeRate))===fee);
}
const assets=new Map([['/',['text/html',readFileSync(join(directory,'index.html'))]],
  ['/signer.js',['text/javascript',readFileSync(join(directory,'signer.js'))]]]);
const send=(res,status,data)=>res.writeHead(status,{'content-type':'application/json'}).end(JSON.stringify(data));
createServer(async(req,res)=>{
  if(req.headers.host!==new URL(origin).host){send(res,400,{error:'Expected loopback host'});return;}
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  try{
    const asset=req.method==='GET'&&assets.get(req.url);
    if(asset){res.writeHead(200,{'content-type':asset[0]}).end(asset[1]);return;}
    if(req.method==='GET'&&req.url==='/review'){
      const hasAttempt=existsSync(attempted);
      if(!hasAttempt)await fresh();
      if(initialization){
        send(res,200,{operation,hash:approved,funder:review.funder,fee:review.fee,
          codeCapacity:String(BigInt(review.anchor.capacity)-BigInt(review.accounting.change)-BigInt(review.fee)),
          change:review.accounting.change,metadata:review.metadata,transaction:review.transaction,
          selected:[review.anchor],attempted:hasAttempt});
      }else send(res,200,{...review,attempted:hasAttempt});
      return;
    }
    if(req.method==='POST'&&req.url==='/submit'&&req.headers.origin===origin){
      assert(!existsSync(attempted),'Existing attempt requires reconciliation');
      let body='';
      for await(const chunk of req){
        body+=chunk;
        if(body.length>400000)throw Error('Publication response exceeds the review size');
      }
      const signed=parse(JSON.parse(body));
      verifyInitializationSignature(tx,signed,tx.inputs.map(()=>({lock:owner})),0,owner.hash());
      await fresh();
      const raw=cccA.JsonRpcTransformers.transactionFrom(signed);
      await rpc('estimate_cycles',[raw]);
      writeFileSync(attempted,JSON.stringify({hash:approved,transaction:raw,attemptedAt:new Date().toISOString()},null,2)+'\n',{flag:'wx'});
      const hash=await rpc('send_transaction',[raw,'passthrough']);
      assert.equal(hash,approved,'Node response requires reconciliation');
      send(res,200,{hash});
      return;
    }
    send(res,404,{error:'Endpoint unavailable'});
  }catch(error){
    const detail=error instanceof Error?error.message:'Publication check failed';
    send(res,409,{error:/fetch failed|timed? ?out|timeout|abort/i.test(detail)?
      'Pudge RPC did not finish verification. Refresh to recheck the approved '+operation+'.':detail});
  }
}).listen(Number(port),'127.0.0.1',()=>console.log(origin+' · '+approved));
