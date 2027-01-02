import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {ccc} from "@ckb-ccc/core";
import {cccA} from "@ckb-ccc/core/advanced";
import {prepareCodeDeployment} from "../lib/v2-engine/deployment.ts";
import {discoverExchangeFunding} from "../lib/v2-engine/exchange-funding.ts";
import {pendingExchangeSpends} from "../lib/v2-engine/exchange-collectors.ts";
import {parseExchangeManifest} from "../lib/v2-engine/exchange-manifest.ts";
import {PUDGE_GATE2_ANCHOR,PUDGE_GATE2_CODES,PUDGE_GATE2_OWNER,PUDGE_GATE2_STAGE_TXS} from "../lib/v2-engine/pudge-public-registry.ts";

const [manifestFile,draftFile,custodyBinary,custodyAddress,output]=process.argv.slice(2);
assert(manifestFile&&draftFile&&custodyBinary,"Pass the verified Phase 2 manifest, draft and recovered RVK binary");
assert(!custodyAddress||output,"Pass a new review output path with the custody address");
const manifest=parseExchangeManifest(JSON.parse(readFileSync(manifestFile,"utf8")),"pudge");
const draft=JSON.parse(readFileSync(draftFile,"utf8"));
const binary=readFileSync(custodyBinary);
assert.equal(ccc.hashCkb(binary),PUDGE_GATE2_CODES.custody,"Recovered bytes differ from the published custody code");
const client=new ccc.ClientPublicTestnet();
const {script:owner}=await ccc.Address.fromString(draft.funding.deployer.address,client);
assert.equal(owner.hash(),PUDGE_GATE2_OWNER);
const custody=custodyAddress?(await ccc.Address.fromString(custodyAddress,client)).script:owner;
if(custodyAddress){
  assert(custody.codeHash===owner.codeHash&&custody.hashType==="type"&&custody.args.length===42,"Use a standard Pudge secp custody address");
  assert(!custody.eq(owner),"Use a dedicated address separate from funding and platform fees");
}
const rpc=async(method,params=[])=>{
  for(const url of ["https://testnet.ckb.dev/","https://testnet.ckbapp.dev/"]){
    try{
      const r=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),signal:AbortSignal.timeout(15000)});
      const row=await r.json();
      if(!r.ok||row.error)throw Error(row.error?.message??r.statusText);
      return row.result;
    }catch(error){if(url.includes("ckbapp"))throw Error(method+": "+error.message);}
  }
};
const [genesis,pool,consensus]=await Promise.all([rpc("get_block_hash",["0x0"]),rpc("tx_pool_info"),rpc("get_consensus")]);
assert.equal(genesis,manifest.genesis);
for(const pin of [draft.deps.secp,...draft.deps.secpMembers]){
  const result=await rpc("get_live_cell",[{tx_hash:pin.outPoint.txHash,index:ccc.numToHex(BigInt(pin.outPoint.index))},true,true]);
  assert.equal(result.status,"live");
  assert.equal(result.cell.data.hash,pin.dataHash);
}
const blocked=new Set(Array.from({length:5},(_,i)=>PUDGE_GATE2_STAGE_TXS.code+":"+i));
blocked.add(PUDGE_GATE2_ANCHOR.txHash+":"+BigInt(PUDGE_GATE2_ANCHOR.index));
const candidates=[];
const explicit=process.env.BRANT_RVK_FUNDING_OUTPOINT;
if(explicit){
  assert(/^0x[0-9a-f]{64}:0x[0-9a-f]+$/.test(explicit),"Invalid explicit Brant funding outpoint");
  const [txHash,index]=explicit.split(":");
  const key=txHash+":"+BigInt(index);
  assert(!blocked.has(key)&&!Object.values(manifest.codes).some(pin=>ccc.OutPoint.from(pin.outPoint).eq({txHash,index})));
  const [live,pending,record]=await Promise.all([rpc("get_live_cell",[{tx_hash:txHash,index},true,true]),
    pendingExchangeSpends(rpc),rpc("get_transaction",[txHash,"0x1"])]);
  assert.equal(live.status,"live");
  assert.equal(record.tx_status.status,"committed");
  assert.equal(await rpc("get_block_hash",[record.tx_status.block_number]),record.tx_status.block_hash);
  assert(!pending.has(key),"The Brant funding outpoint is being spent");
  const {output,data}=live.cell;
  assert(!output.type&&data.content==="0x"&&owner.eq({codeHash:output.lock.code_hash,hashType:output.lock.hash_type,args:output.lock.args}),
    "The funding outpoint is not plain Main change");
  candidates.push({outPoint:{txHash,index},capacity:BigInt(output.capacity),lock:owner,data:data.content});
}else{
  assert(!custodyAddress,"Pin an explicit Brant funding outpoint when preparing the owner review");
  for await(const cell of discoverExchangeFunding(rpc,{genesis,owner,blocked,protectedCodes:manifest.codes}))candidates.push(cell);
}
const rate=BigInt(pool.min_fee_rate);
const result=prepareCodeDeployment([{name:"RVK custody",data:ccc.hexFrom(binary),expectedDataHash:PUDGE_GATE2_CODES.custody}],
  candidates,owner,{...manifest.wallets.secp,depType:"depGroup"},rate,[...blocked],custody);
if(result.status!=="review")throw Error("Insufficient ordinary funding for the custody code replacement");
assert(result.size+4n<=BigInt(consensus.max_block_bytes));
assert(!pool.tx_size_limit||result.size+4n<=BigInt(pool.tx_size_limit));
assert.equal(ccc.hashCkb(result.transaction.outputsData[0]),PUDGE_GATE2_CODES.custody);
const report={status:custodyAddress?"unsigned-owner-review":"estimate-only",genesis,
  source:{txHash:PUDGE_GATE2_STAGE_TXS.code,index:"0x0",dataHash:PUDGE_GATE2_CODES.custody},size:result.size,
  feeRate:rate,fee:result.fee,codeCapacity:result.outputCapacity,change:result.change,available:candidates.reduce((sum,c)=>sum+c.capacity,0n),
  inputs:result.selected.map(({outPoint,capacity})=>({outPoint,capacity}))};
const encode=value=>JSON.stringify(value,(_,item)=>typeof item==="bigint"?item.toString():item,2);
if(custodyAddress){
  const review={...report,owner:owner.hash(),funder:draft.funding.deployer.address,custodyAddress,
    hash:result.hash,selected:result.selected,transaction:cccA.JsonRpcTransformers.transactionFrom(result.transaction)};
  writeFileSync(output,encode(review)+"\n",{flag:"wx"});
}
console.log(encode(report));
