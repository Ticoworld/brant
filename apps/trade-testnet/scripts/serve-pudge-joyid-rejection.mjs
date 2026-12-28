import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {resolvePudgeJoyIdCandidate,pudgeJoyIdCodeHash} from '../lib/v2-engine/pudge-joyid-candidate.ts';
import {PUDGE_GATE2_GENESIS} from '../lib/v2-engine/pudge-public-registry.ts';
import {pudgeJoyIdCandidateCodes as pins} from '../lib/v2-engine/pudge-joyid-candidate-codes.ts';

const [,,bundle,reviewFile]=process.argv;
const review=JSON.parse(readFileSync(reviewFile,'utf8'));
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
      await verify();
      send(res,200,{...review,rejected:existsSync(evidence)});
      return;
    }
    if(req.method==='POST'&&req.url==='/rejection'&&req.headers.origin===origin){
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
