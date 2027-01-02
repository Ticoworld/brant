import assert from "node:assert/strict";
import {createServer} from "node:http";
import {existsSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {ccc} from "@ckb-ccc/core";
import {cccA} from "@ckb-ccc/core/advanced";
import {verifyInitializationSignature} from "../lib/v2-engine/initialization-signature.ts";
import {PUDGE_GATE2_CODES,PUDGE_GATE2_GENESIS,PUDGE_GATE2_OWNER} from "../lib/v2-engine/pudge-public-registry.ts";

const [dir,file,pinnedHash]=process.argv.slice(2);
const review=JSON.parse(readFileSync(file,"utf8"));
const parse=raw=>ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(raw));
const tx=parse(review.transaction);
const client=new ccc.ClientPublicTestnet({url:"https://testnet.ckb.dev/",fallbacks:[]});
const {script:owner}=await ccc.Address.fromString(review.funder,client);
const {script:custody}=await ccc.Address.fromString(review.custodyAddress,client);
const input=review.selected[0];
const hash=tx.hash();
assert.equal(review.status,"unsigned-owner-review");
assert.equal(hash,pinnedHash);
assert.equal(review.hash,hash);
assert.equal(review.genesis,PUDGE_GATE2_GENESIS);
assert.equal(owner.hash(),PUDGE_GATE2_OWNER);
assert(!owner.eq(custody));
assert(tx.inputs.length===1&&tx.inputs[0].previousOutput.eq(input.outPoint));
assert(tx.outputs.length===2&&tx.outputs[0].lock.eq(custody)&&tx.outputs[1].lock.eq(owner)&&tx.outputs.every(output=>!output.type));
assert.equal(ccc.hashCkb(tx.outputsData[0]),PUDGE_GATE2_CODES.custody);
assert.equal(tx.outputsData[1],"0x");
assert.equal(tx.outputs[0].capacity,BigInt(review.codeCapacity));
assert.equal(tx.outputs[1].capacity,BigInt(review.change));
assert.equal(BigInt(input.capacity)-tx.getOutputsCapacity(),BigInt(review.fee));

const rpc=async(method,params=[])=>{
 const response=await fetch("https://testnet.ckb.dev/",{method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(20000)});
 const row=await response.json();
 if(!response.ok||row.error)throw Error(row.error?.message??response.statusText);
 return row.result;
};
async function fresh(){
 const [genesis,cell,pool]=await Promise.all([
  rpc("get_block_hash",["0x0"]),rpc("get_live_cell",[{tx_hash:input.outPoint.txHash,index:input.outPoint.index},true,true]),rpc("tx_pool_info"),
 ]);
 assert.equal(genesis,PUDGE_GATE2_GENESIS);
 assert.equal(cell.status,"live","The reviewed Main change cell is unavailable");
 const {output,data}=cell.cell;
 assert(!output.type&&data.content==="0x"&&BigInt(output.capacity)===BigInt(input.capacity));
 assert(owner.eq({codeHash:output.lock.code_hash,hashType:output.lock.hash_type,args:output.lock.args}));
 assert(tx.estimateFee(BigInt(pool.min_fee_rate))<=BigInt(review.fee),"Pudge fee minimum changed");
 const known=await client.getKnownScript(ccc.KnownScript.Secp256k1Blake160);
 const [secp]=await client.getCellDeps(known.cellDeps);
 assert(tx.cellDeps.length===1&&tx.cellDeps[0].eq(secp),"Unexpected Main signature dependency");
}
const attempt=join(dir,"rvk-custody-attempt.json");
const host="127.0.0.1:3168",origin="http://"+host;
const assets=new Map([["/",["text/html; charset=utf-8","index.html"]],["/signer.js",["text/javascript; charset=utf-8","signer.js"]]]
  .map(([route,[type,name]])=>[route,{type,content:readFileSync(join(dir,name))}]));
const json=(res,code,body)=>res.writeHead(code,{"content-type":"application/json"}).end(JSON.stringify(body));
createServer(async(req,res)=>{
 res.setHeader("Cache-Control","no-store");
 res.setHeader("X-Content-Type-Options","nosniff");
 res.setHeader("Content-Security-Policy","frame-ancestors 'none'");
 if(req.headers.host!==host)return json(res,400,{error:"Use the local signing URL"});
 try{
  const asset=req.method==="GET"&&assets.get(req.url);
  if(asset)return res.writeHead(200,{"content-type":asset.type}).end(asset.content);
  if(req.method==="GET"&&req.url==="/review"){
   const attempted=existsSync(attempt);
   let message;
   if(attempted){
     const receipt=(await rpc("get_transaction",[hash,"0x1"]))?.tx_status;
     if(receipt?.status==="committed"&&await rpc("get_block_hash",[receipt.block_number])===receipt.block_hash){
       const live=await rpc("get_live_cell",[{tx_hash:hash,index:"0x0"},true,true]);
       assert(live?.status==="live"&&ccc.hashCkb(live.cell.data.content)===PUDGE_GATE2_CODES.custody);
       message="RVK custody replacement confirmed on Pudge";
     }else message="Signature saved. Check the exact hash for confirmation before any retry";
   }else await fresh();
   return json(res,200,{...review,attempted,message,label:"Restore RVK custody code"});
  }
  if(req.method==="POST"&&req.url==="/submit"&&req.headers.origin===origin){
   assert(!existsSync(attempt),"An existing approval needs reconciliation");
   let body="";
   for await(const chunk of req){body+=chunk;assert(body.length<400000,"Unexpected wallet response size");}
   const signed=parse(JSON.parse(body));
   verifyInitializationSignature(tx,signed,[{lock:owner}],0,owner.hash());
   await fresh();
   const raw=cccA.JsonRpcTransformers.transactionFrom(signed);
   const estimate=await rpc("estimate_cycles",[raw]);
   assert(BigInt(estimate.cycles)>0n);
   writeFileSync(attempt,JSON.stringify({hash,transaction:raw,cycles:estimate.cycles,at:new Date().toISOString()},null,2)+"\n",{flag:"wx"});
   const accepted=await rpc("send_transaction",[raw,"passthrough"]);
   assert.equal(accepted,hash);
   return json(res,200,{hash});
  }
  return json(res,404,{error:"Endpoint unavailable"});
 }catch(error){return json(res,409,{error:error.message});}
}).listen(3168,"127.0.0.1",()=>console.log(origin+" · "+hash));
