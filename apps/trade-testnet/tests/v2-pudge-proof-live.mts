// Read-only public Pudge calls. No key, signature or transaction submission.
import assert from 'node:assert/strict';
import {ccc} from '@ckb-ccc/core';
import {POST as tradeProof} from '../app/api/v2/pudge-proof/route.ts';
import {getPudgeMarketData} from '../lib/pudge-market-service.ts';
import {PUDGE_GATE2_GENESIS,PUDGE_GATE2_INITIALIZATION} from '../lib/v2-engine/pudge-public-registry.ts';
assert(process.env.ROVEKO_SMT_BINARY&&process.env.ROVEKO_PROOF_BINARY&&process.env.ROVEKO_RECOVERY_COLLECTOR,'Set proof tool paths');
const node=async(method:string,params:unknown[])=>{
  const response=await fetch('https://testnet.ckb.dev/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(15000)});
  const reply=await response.json();if(reply.error)throw Error(reply.error.message);return reply.result;
};
const market=await getPudgeMarketData(),manifest=market.manifest,owner=manifest.journal.owner;
assert.equal(manifest.initializationTransactionHash,PUDGE_GATE2_INITIALIZATION);
const ask=(body:object,origin='http://127.0.0.1')=>tradeProof(new Request('http://127.0.0.1/api/v2/pudge-proof',{method:'POST',
  headers:{host:'127.0.0.1',origin,'content-type':'application/json'},body:JSON.stringify({manifest,owner,side:'buy',quantity:'1',...body})}));

const response=await ask({});assert.equal(response.status,200,await response.clone().text());
const {genesis,proof,points}=await response.json();
assert.equal(genesis,PUDGE_GATE2_GENESIS);assert.equal(proof.side,'buy');assert.equal(proof.quantity,'1');
// The proof must start from the custody cell that is live on chain right now.
assert.deepEqual([points[2].tx_hash,BigInt(points[2].index)],[proof.tip_outpoint.tx_hash,BigInt(proof.tip_outpoint.index)]);
const live=await node('get_live_cell',[{tx_hash:points[2].tx_hash,index:ccc.numToHex(BigInt(points[2].index))},true]);
assert.equal(live.status,'live');assert.equal(proof.old_root,'0x'+live.cell.data.content.slice(34));assert.notEqual(proof.new_root,proof.old_root);
assert.equal(ccc.Script.from({codeHash:live.cell.output.lock.code_hash,hashType:live.cell.output.lock.hash_type,args:live.cell.output.lock.args}).hash(),ccc.Script.from(manifest.scripts.custody).hash());

assert.equal((await ask({quantity:'0'})).status,400);
assert.equal((await ask({},'https://example.com')).status,403);
assert.equal((await ask({manifest:{...manifest,initializationTransactionHash:'0x'+'99'.repeat(32)}})).status,403);
console.log('Pudge proof route passed for the registered market, live custody',points[2].tx_hash);
process.exit(0);
