import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {verifyJoyIdDependencies} from './verify-p13c-joyid-dependencies.mjs';
import {bindIsolatedJoyIdMainKey} from '../lib/v2-engine/isolated-joyid-main-key.ts';
import {buildReviewedTransaction} from '../lib/v2-engine/review.ts';
import {decodeCurve} from '../lib/v2-engine/curve.ts';

const [, , directory,evidenceFile,port,proofBinary] = process.argv;
assert(directory && evidenceFile && proofBinary && /^\d{4,5}$/.test(port) && Number(port)<=65535);
const load = file => JSON.parse(readFileSync(file,'utf8'));
const save = (file,value) => writeFileSync(file,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const evidence = load(evidenceFile);
const identity = load(join(directory,'connected-identity.json'));
const reviewFile = join(directory,'buy-review.json');
assert(!existsSync(reviewFile),'A Buy review already exists');
assert.equal(identity.genesis,evidence.genesis);
const rpc = async (method,params=[]) => {
  const response = await fetch('http://127.0.0.1:'+port,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(10000)});
  assert(response.ok);
  const body = await response.json();
  if (body.error) throw Error(JSON.stringify(body.error));
  return body.result;
};
const profile = await verifyJoyIdDependencies(rpc,evidence.genesis,{localGenesisTypes:true});
const client = new ccc.ClientPublicTestnet();
const known = await client.getKnownScript(ccc.KnownScript.JoyId);
const address = await ccc.Address.fromString(identity.hostedAddress,client);
const owner = bindIsolatedJoyIdMainKey({keyType:'main_key',publicKey:identity.publicKey},address.script,known.codeHash,profile.lockCodeHash);
assert.equal(owner.lock.hash(),identity.isolatedOwner);
const canonical = async label => {
  const hash = evidence.receipts.find(row=>row.label===label).receipt.transaction.hash;
  const row = await rpc('get_transaction',[hash]);
  assert.equal(row.tx_status.status,'committed');
  assert.equal(await rpc('get_block_hash',[row.tx_status.block_number]),row.tx_status.block_hash);
  const transaction = ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(row.transaction));
  assert.equal(transaction.hash(),hash);
  return transaction;
};
const [init,sell,exit] = await Promise.all(['initialization','sell','backendOffWithdrawal'].map(canonical));
assert.equal(init.hash(),identity.initialization);
const rpcPoint = (txHash,index) => ({tx_hash:txHash,index:ccc.numToHex(index)});
const liveCell = async (transaction,index) => {
  const point = rpcPoint(transaction.hash(),index);
  const {status,cell} = await rpc('get_live_cell',[point,true]);
  const output = transaction.outputs[index];
  assert.equal(status,'live');
  assert.equal(ccc.CellOutput.from(cccA.JsonRpcTransformers.cellOutputTo(cell.output)).toHex(),output.toHex());
  assert.equal(cell.data.content,transaction.outputsData[index]);
  return {outPoint:{txHash:point.tx_hash,index:point.index},capacity:output.capacity,lock:output.lock,type:output.type,data:cell.data.content};
};
const state = await Promise.all([liveCell(sell,0),liveCell(sell,1),liveCell(exit,0),liveCell(exit,1)]);
for (const [i,cell] of state.entries()) {
  assert(cell.lock.eq(init.outputs[i].lock));
  assert(cell.type?.eq(init.outputs[i].type));
}
const [market,marker,custody,custodyMarker] = state;
const root = '0x'+custody.data.slice(34);
const leaf = init.outputs[4].lock.hash();
assert(![leaf,evidence.owner].includes(owner.lock.hash()));
const domain = {genesis_hash:evidence.genesis,market_script_hash:market.lock.hash(),xudt_type_script_hash:market.type.hash(),custody_marker_type_hash:custodyMarker.type.hash()};
const record = (owner_lock_hash,balance,revision) => ({owner_lock_hash,balance,revision,active:balance!=='0'});
const proof = JSON.parse(execFileSync(proofBinary,['proof','-','-'],{encoding:'utf8',input:JSON.stringify({
  domain,op:1,owners:[record(leaf,'7','0'),record(evidence.owner,'0','3')],updates:[record(owner.lock.hash(),'2','1')],
})}));
assert.equal(proof.old_root,root);
assert(proof.proof.old_root_verified && proof.proof.new_root_verified);
for (const script of [market.lock,marker.type,custody.lock,custodyMarker.type,market.type]) {
  const cells = await Promise.all(sell.cellDeps.filter(dep=>dep.depType==='code').map(dep=>rpc('get_live_cell',[rpcPoint(dep.outPoint.txHash,dep.outPoint.index),true])));
  assert(cells.some(row=>row.status==='live'&&row.cell.data.hash===script.codeHash),'Market executable is unavailable');
}
const secp = sell.cellDeps.find(dep=>dep.depType==='depGroup');
const block0 = await rpc('get_block_by_number',['0x0']);
assert.equal(block0.header.hash,evidence.genesis);
assert.equal(secp.outPoint.txHash,block0.transactions[1].hash);
assert.equal(secp.outPoint.index,0n);
const require = createRequire(new URL('../../../labs/rebuild/native/src/lib.cjs',import.meta.url));
const fixture = require('./lib.cjs');
const signGroup = require(join(fixture.ROOT,'node_modules/@nervosnetwork/ckb-sdk-core/lib/signWitnessGroup.js')).default;
const fundingFile = join(directory,'buy-funding.json');
const fee = 1_000_000n;
const requested = 500n*100_000_000n;
let fundingHash;
if (existsSync(fundingFile)) {
  fundingHash = load(fundingFile).hash;
} else {
  const sponsor = ccc.Script.from(fixture.locks[2]);
  const genesisTx = ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(block0.transactions[0]));
  const sponsorPoint = genesisTx.outputs.findIndex(output=>output.lock.eq(sponsor)&&!output.type);
  assert(sponsorPoint>=0);
  const input = await liveCell(genesisTx,sponsorPoint);
  const funding = ccc.Transaction.from({
    inputs:[{previousOutput:input.outPoint,since:0n}],cellDeps:[secp],
    outputs:[{lock:owner.lock,capacity:requested},{lock:sponsor,capacity:input.capacity-requested-fee}],
    outputsData:['0x','0x'],witnesses:['0x'],
  });
  funding.witnesses[0]=signGroup(fixture.keys[2],funding.hash(),[{lock:'',inputType:'',outputType:''}])[0];
  await rpc('estimate_cycles',[cccA.JsonRpcTransformers.transactionFrom(funding)]);
  fundingHash = funding.hash();
  await rpc('send_transaction',[cccA.JsonRpcTransformers.transactionFrom(funding),'passthrough']);
  save(fundingFile,{hash:fundingHash,genesis:evidence.genesis,owner:identity.isolatedOwner});
}
let fundingRow;
for(let i=0;i<20;i++){
  fundingRow=await rpc('get_transaction',[fundingHash]);
  if(fundingRow?.tx_status.status==='committed')break;
  await rpc('generate_block');
}
assert.equal(fundingRow?.tx_status.status,'committed');
assert.equal(await rpc('get_block_hash',[fundingRow.tx_status.block_number]),fundingRow.tx_status.block_hash);
const fundingTx = ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(fundingRow.transaction));
assert.equal(fundingTx.hash(),fundingHash);
const funding = await liveCell(fundingTx,0);
assert(funding.lock.eq(owner.lock) && funding.capacity===requested && funding.data==='0x'&&!funding.type);
const review = buildReviewedTransaction({
  curve:decodeCurve(market.lock.args,market.data),cells:[...state,funding],custodyAmount:Buffer.from(custody.data.slice(2,34),'hex').readBigUInt64LE(),
  newRoot:proof.new_root,witness:proof.contract_witness.hex,fee,side:'buy',quantity:2n,
},sell.cellDeps,evidence.genesis,owner.lock.hash());
assert.equal(review.custodyRoot,root);
save(reviewFile,{
  genesis:evidence.genesis,market:market.lock.hash(),owner:identity.isolatedAddress,hash:review.transaction.hash(),side:'buy',quantity:'2',
  amount:String(review.amount),fee:String(fee),rpcTransaction:cccA.JsonRpcTransformers.transactionFrom(review.transaction),
});
console.log(JSON.stringify({hash:review.transaction.hash(),amount:String(review.amount),fee:String(fee),fundingHash}));
