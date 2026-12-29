import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {resolvePudgeJoyIdCandidate,pudgeJoyIdCodeHash,signReviewedJoyIdTransaction} from '../lib/v2-engine/pudge-joyid-candidate.ts';
import {PUDGE_GATE2_GENESIS} from '../lib/v2-engine/pudge-public-registry.ts';
import {pudgeJoyIdCandidateCodes as pins} from '../lib/v2-engine/pudge-joyid-candidate-codes.ts';

const [,,bundle,reviewFile,approved,digest,identityFile]=process.argv;
const rawReview=readFileSync(reviewFile);
const review=JSON.parse(rawReview);
const acceptance=Boolean(approved);
assert(review.side==='buy'||(acceptance&&review.side==='sell'),'Unsupported JQT review side');
const attempt=join(bundle,`${review.side}-attempt.json`);
if(acceptance){
  assert.equal(review.hash,approved);
  assert.equal(createHash('sha256').update(rawReview).digest('hex'),digest);
  assert(identityFile,'Expected a reviewed JoyID identity');
  if(review.side==='buy')assert(review.rejection?.reviewHash&&review.rejection.reviewHash!==approved,'Expected a separate approved Buy after rejection');
  else assert(/^0x[0-9a-f]{64}$/.test(review.predecessor)&&review.predecessor!==approved,'Expected a confirmed predecessor Buy');
}
const tx=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(review.transaction));
const client=new ccc.ClientPublicTestnet({url:'https://testnet.ckbapp.dev/',fallbacks:['https://testnet.ckb.dev/'],timeout:15000});
const owner=(await ccc.Address.fromString(review.owner,client)).script;
const evidence=join(bundle,'rejection.json');
const origin='http://127.0.0.1:3164';
assert.equal(tx.hash(),review.hash);
assert.equal(review.genesis,PUDGE_GATE2_GENESIS);
assert(owner.codeHash===pudgeJoyIdCodeHash&&owner.hashType==='type'&&/^0x0001[0-9a-f]{40}$/.test(owner.args));
assert(tx.inputs.length===5&&tx.outputs.length===5&&tx.witnesses.length===6&&tx.headerDeps[0]===review.genesis);
assert(tx.outputs[4].lock.eq(owner)&&tx.outputs[0].lock.hash()===review.market);
const assets=new Map([['/',['text/html',readFileSync(join(bundle,'index.html'))]],['/signer.js',['text/javascript',readFileSync(join(bundle,'signer.js'))]]]);
async function verify(){
  const [joy,known,inputs,dependencies,seen]=await Promise.all([
    resolvePudgeJoyIdCandidate(client),client.getTransaction(review.initialization),
    Promise.all(tx.inputs.map(i=>client.getCellLiveNoCache(i.previousOutput,true))),
    Promise.all(tx.cellDeps.map(d=>client.getCellLiveNoCache(d.outPoint,true))),
    client.getTransaction(review.hash),
  ]);
  assert(!seen||seen.status==='unknown','Reviewed transaction is already known to the node');
  assert(known?.status==='committed'&&known.transaction.outputs[0].lock.hash()===review.market&&
    (await client.getHeaderByNumberNoCache(known.blockNumber))?.hash===known.blockHash,'JQT market initialization is not canonical');
  if(review.side==='sell'){
    const buy=await client.getTransaction(review.predecessor);
    assert(buy?.status==='committed'&&buy.transaction.hash()===review.predecessor&&
      (await client.getHeaderByNumberNoCache(buy.blockNumber))?.hash===buy.blockHash,'Predecessor Buy is not canonical');
    assert(tx.inputs.every((input,i)=>input.previousOutput.txHash===review.predecessor&&input.previousOutput.index===BigInt(i)),
      'Sell inputs do not match the reviewed Buy outputs');
    assert.equal(inputs[0].cellOutput.capacity-tx.outputs[0].capacity,BigInt(review.amount),'Reviewed Sell payout changed');
    assert.equal(tx.outputs[4].capacity-inputs[4].cellOutput.capacity,BigInt(review.amount)-BigInt(review.fee),'Reviewed net Sell payout changed');
  }
  assert(dependencies.every(Boolean),'A reviewed dependency is unavailable');
  for(const {dep,dataHash} of joy){
    const i=tx.cellDeps.findIndex(d=>d.depType==='code'&&d.outPoint.eq(dep.outPoint));
    assert(i>=0&&ccc.hashCkb(dependencies[i].outputData)===dataHash,'Reviewed JoyID dependency changed');
  }
  const hashes=tx.cellDeps.flatMap((dep,i)=>dep.depType==='code'?[ccc.hashCkb(dependencies[i].outputData)]:[]);
  assert([pins.market,pins.marker,pins.custody,pins.custodyMarker,pins.xudt].every(hash=>hashes.includes(hash)),'Candidate executable changed');
  for(const [i,cell] of inputs.entries()){
    const expected=review.selected[i];
    assert(cell?.outPoint.eq(expected.outPoint)&&cell.cellOutput.toHex()===ccc.CellOutput.from(expected).toHex()&&
      cell.outputData===expected.data,'A reviewed input changed');
  }
  assert(inputs[4].cellOutput.lock.eq(owner)&&!inputs[4].cellOutput.type&&inputs[4].outputData==='0x');
  assert.equal('0x'+inputs[2].outputData.slice(34),review.custodyRoot);
  assert.equal(inputs.reduce((sum,c)=>sum+c.cellOutput.capacity,0n)-tx.outputs.reduce((sum,c)=>sum+c.capacity,0n),BigInt(review.fee));
  if(acceptance){
    const sized=tx.clone();
    sized.setWitnessArgsAt(4,{lock:'0x'+'00'.repeat(1000)});
    assert(sized.estimateFee(await client.getFeeRate())<=BigInt(review.fee),'Approved fee below current estimate');
  }
  return {genesis:review.genesis,reviewHash:review.hash,checkedAt:new Date().toISOString(),inputOutpoints:review.selected.map(c=>c.outPoint)};
}
const send=(res,status,value)=>res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(value));
createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.headers.host!==new URL(origin).host){send(res,400,{error:'Invalid host'});return;}
  try{
    const asset=req.method==='GET'&&assets.get(req.url);
    if(asset){res.writeHead(200,{'Content-Type':asset[0]}).end(asset[1]);return;}
    if(req.method==='GET'&&req.url==='/review'){
      const attempted=acceptance&&existsSync(attempt);
      if(!attempted)await verify();
      send(res,200,{...review,rejected:existsSync(evidence),acceptance,attempted});
      return;
    }
    if(acceptance&&req.method==='POST'&&req.url==='/submit'&&req.headers.origin===origin){
      assert(!existsSync(attempt),'Existing trade attempt requires reconciliation');
      let body='';
      for await(const chunk of req){body+=chunk;if(body.length>32000)throw Error('Signed response exceeds review size');}
      const signed=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(JSON.parse(body)));
      const identity=JSON.parse(readFileSync(identityFile,'utf8'));
      assert.equal(identity.hostedAddress,review.owner);
      await signReviewedJoyIdTransaction({
        getAddressObj:async()=>new ccc.Address(owner,'ckt'),
        getIdentity:async()=>JSON.stringify({keyType:'main_key',publicKey:identity.publicKey}),
        signOnlyTransaction:async()=>signed,
      },tx,owner,4,async()=>{});
      await verify();
      // The node validates the actual passkey witness, covenant and proof.
      const raw=cccA.JsonRpcTransformers.transactionFrom(signed);
      const response=await fetch('https://testnet.ckb.dev/',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method:'estimate_cycles',params:[raw]}),signal:AbortSignal.timeout(20000)});
      assert(response.ok,'Pudge validation RPC failed');
      const result=await response.json();
      if(result.error)throw Error(result.error.message);
      assert(result.result?.cycles,'Pudge did not validate the signed trade');
      writeFileSync(attempt,JSON.stringify({hash:approved,attemptedAt:new Date().toISOString(),transaction:raw},null,2)+'\n',{flag:'wx'});
      const submitted=await fetch('https://testnet.ckb.dev/',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method:'send_transaction',params:[raw,'passthrough']}),signal:AbortSignal.timeout(20000)});
      assert(submitted.ok,'Submission outcome requires reconciliation');
      const reply=await submitted.json();
      if(reply.error)throw Error(reply.error.message);
      const hash=reply.result;
      assert.equal(hash,approved,'Node response requires reconciliation');
      send(res,200,{hash});
      return;
    }
    if(!acceptance&&req.method==='POST'&&req.url==='/rejection'&&req.headers.origin===origin){
      let body='';
      for await(const chunk of req){body+=chunk;if(body.length>4096)throw Error('Invalid cancellation report');}
      const {hash,message}=JSON.parse(body);
      assert(hash===review.hash&&typeof message==='string'&&/reject|declin|denied|cancel|closed/i.test(message),'Unexpected cancellation report');
      const checked=await verify();
      writeFileSync(evidence,JSON.stringify({...checked,browserReportedCancellation:message},null,2)+'\n',{flag:'wx'});
      send(res,200,{recorded:true});
      return;
    }
    send(res,404,{error:'Endpoint unavailable'});
  }catch(error){send(res,409,{error:error instanceof Error?error.message:'Live review unavailable'});}
}).listen(3164,'127.0.0.1',()=>console.log(origin+' · '+review.hash));
