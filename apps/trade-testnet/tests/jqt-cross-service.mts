// Two Brant services, one wallet, one chain. The services share no database,
// so the node's pool and committed history must keep their trades apart.
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {walletHolds} from '../lib/v2-engine/wallet-holds.ts';
import {assertInputsFree} from '../lib/v2-engine/funding-reservations-client.ts';
import {selectTradeFunding} from '../lib/v2-engine/multi-funding.ts';
import {fixedTradeReservations} from '../lib/v2-engine/fixed-trade-reservations.ts';
import {retireSuperseded,supersededBy} from '../lib/v2-engine/superseded-attempt.ts';
import {PUDGE_GATE2_GENESIS as genesis} from '../lib/v2-engine/pudge-public-registry.ts';

const h=(n:number)=>'0x'+n.toString(16).padStart(64,'0'),unit=100_000_000n;
const owner=ccc.Script.from({codeHash:'0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8',hashType:'type',args:'0x'+'22'.repeat(20)});
const market=ccc.Script.from({codeHash:h(77),hashType:'data1',args:'0x01'});
type Raw=ReturnType<typeof cccA.JsonRpcTransformers.transactionFrom>&{hash:string};
function build(inputs:[string,number][],outputs:[ccc.Script,bigint][]):Raw{
  const tx=ccc.Transaction.from({inputs:inputs.map(([txHash,index])=>({previousOutput:{txHash,index}})),
    outputs:outputs.map(([lock,capacity])=>({lock,capacity})),outputsData:outputs.map(()=>'0x'),witnesses:inputs.map(()=>'0x')});
  return {...cccA.JsonRpcTransformers.transactionFrom(tx),hash:tx.hash()};
}
// Output 0 is the shared market cell. Outputs 1 and 2 are the wallet's funds.
const start=build([[h(1),0]],[[market,500n*unit],[owner,9000n*unit],[owner,8000n*unit]]);
const winner=build([[start.hash,0],[start.hash,1]],[[market,600n*unit],[owner,8890n*unit]]);
const loser=build([[start.hash,0],[start.hash,2]],[[market,600n*unit],[owner,7890n*unit]]);
const blocks:Raw[][]=[[],[start]];
let pool:Raw[]=[],canonical=true,offline=false;
const find=(hash:string)=>{const height=blocks.findIndex(txs=>txs.some(tx=>tx.hash===hash));return height<0?undefined:{height,tx:blocks[height].find(tx=>tx.hash===hash)!};};
const spent=(hash:string,index:number)=>blocks.flat().some(tx=>tx.inputs.some(({previous_output:p})=>p.tx_hash===hash&&Number(p.index)===index));
const sameLock=(a:{args:string;code_hash:string},b:{args:string;code_hash:string})=>a.args===b.args&&a.code_hash===b.code_hash;
const rpc=async(method:string,params:any[]=[]):Promise<any>=>{
  if(offline)throw Error('offline');
  const tip=blocks.length-1;
  if(method==='get_raw_tx_pool')return {pending:pool.map(tx=>tx.hash),proposed:[]};
  if(method==='get_tip_header')return {number:ccc.numToHex(tip),hash:h(9000+tip)};
  if(method==='get_indexer_tip')return {block_number:ccc.numToHex(tip),block_hash:h(9000+tip)};
  if(method==='get_block_hash'){const n=Number(params[0]);return n===0?genesis:canonical||n<2?h(9000+n):h(8000+n);}
  if(method==='get_block'){const n=Number(BigInt(params[0]))-9000;return {header:{hash:params[0],number:ccc.numToHex(n)},transactions:blocks[n]};}
  if(method==='get_transaction'){
    const waiting=pool.find(tx=>tx.hash===params[0]);if(waiting)return {transaction:waiting,tx_status:{status:'pending'}};
    const found=find(params[0]);
    return found?{transaction:found.tx,tx_status:{status:'committed',block_hash:h(9000+found.height),block_number:ccc.numToHex(found.height)}}:{transaction:null,tx_status:{status:'unknown'}};
  }
  if(method==='get_live_cell'){
    const {tx_hash,index}=params[0],found=find(tx_hash),n=Number(index);
    if(!found||spent(tx_hash,n))return {status:'unknown'};
    return {status:'live',block_hash:h(9000+found.height),cell:{output:found.tx.outputs[n],data:{content:'0x'}}};
  }
  if(method==='get_cells')return {objects:blocks.flat().flatMap(tx=>tx.outputs.map((output,n)=>({out_point:{tx_hash:tx.hash,index:ccc.numToHex(n)},output,output_data:'0x'})))
    .filter(cell=>sameLock(cell.output.lock,params[0].script)&&!spent(cell.out_point.tx_hash,Number(cell.out_point.index))),last_cursor:'0x'};
  if(method==='get_transactions')return params[3]?{objects:[],last_cursor:params[3]}:{objects:blocks.flat().flatMap(tx=>tx.inputs.flatMap(({previous_output:p})=>{
    const source=find(p.tx_hash)?.tx.outputs[Number(p.index)];
    return source&&sameLock(source.lock,params[0].script)?[{tx_hash:tx.hash,io_type:'input'}]:[];
  })),last_cursor:'0x1'};
  throw Error('Unexpected RPC '+method);
};
const points=(tx:Raw)=>tx.inputs.map(({previous_output:p})=>({outPoint:{txHash:p.tx_hash,index:p.index}}));
const select=async(held:Set<string>)=>(await selectTradeFunding(rpc,owner,100n*unit,undefined,held,genesis)).outPoint;
const dir=mkdtempSync(join(tmpdir(),'brant-jqt-')),journalA=join(dir,'a.sqlite'),journalB=join(dir,'b.sqlite');

// Idle: nothing is held and the largest cell funds the trade.
assert.equal((await walletHolds(rpc,genesis,owner.hash(),journalA)).size,0,'a missing journal holds nothing');
assert.equal(Number((await select(new Set())).index),1);

// Service B broadcasts. Service A has no record of it, but sees the pool.
pool=[winner];
const held=await walletHolds(rpc,genesis,owner.hash(),journalA);
assert.deepEqual([...held].sort(),[`${start.hash}:0`,`${start.hash}:1`]);
assert.equal(Number((await select(held)).index),2,'service A must not pick the cell service B is spending');
assert.throws(()=>assertInputsFree(held,points(winner),1),/already in use/);
assert.throws(()=>assertInputsFree(held,points(loser),1),/Another trade in this market is confirming/,'two trades cannot share a market cell');
pool=[];assertInputsFree(await walletHolds(rpc,genesis,owner.hash(),journalA),points(loser),1);

// The exchange journal of the same service also counts, once submitted.
const db=new DatabaseSync(journalA),reservations=fixedTradeReservations(db),scope={genesis,owner:owner.hash()};
const handle=reservations.reserve(scope,h(5),[{txHash:start.hash,index:'0x1'}]);
assert.equal((await walletHolds(rpc,genesis,owner.hash(),journalA)).size,0,'an unsigned review holds nothing');
reservations.markSubmitted(handle);
assert.deepEqual([...await walletHolds(rpc,genesis,owner.hash(),journalA)],[`${start.hash}:1`]);
assert.equal((await walletHolds(rpc,genesis,h(6),journalA)).size,0,'another wallet is unaffected');
assert.equal((await walletHolds(rpc,genesis,owner.hash(),journalB)).size,0,'the other service keeps its own journal');
db.close();

// Both were signed at once. One commits; the other must not stay pending.
const attempt={genesis,txHash:loser.hash,transaction:loser};
assert.equal(await supersededBy(attempt,rpc),undefined,'live inputs: it may still settle');
pool=[loser];assert.equal(await supersededBy(attempt,rpc),undefined,'pending: it may still settle');pool=[];
blocks.push([winner]);
offline=true;assert.equal(await supersededBy(attempt,rpc),undefined,'an outage proves nothing');offline=false;
canonical=false;assert.equal(await supersededBy(attempt,rpc),undefined,'an orphaned block proves nothing');canonical=true;
assert.equal(await supersededBy({genesis:h(3),txHash:loser.hash,transaction:loser},rpc),undefined,'wrong chain proves nothing');
assert.equal(await supersededBy(attempt,rpc),winner.hash);
assert.equal(await supersededBy({genesis,txHash:winner.hash,transaction:winner},rpc),undefined,'the winner is never retired');

const values=new Map([['trade','signed'],['trade:submitted',loser.hash]]);
const storage={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>void values.set(k,v),removeItem:(k:string)=>void values.delete(k)};
assert.equal(retireSuperseded(storage,'trade','older'),false,'a newer record is kept');
assert.equal(retireSuperseded(storage,'trade','signed'),true);
assert.deepEqual([...values],[['trade:superseded','signed']]);
console.log('JQT cross-service checks passed');
