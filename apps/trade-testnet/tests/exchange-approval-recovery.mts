import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { ccc } from "@ckb-ccc/core";
import { exchangeReviewJournal } from "../lib/v2-engine/exchange-review-journal.ts";
import { directExchangeReceipt } from "../lib/v2-engine/exchange-direct-receipt.ts";

const genesis="0x"+"11".repeat(32);
const owner=ccc.Script.from({
  codeHash:"0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8",
  hashType:"type",args:"0x"+"22".repeat(20),
});
const input={outPoint:{txHash:"0x"+"33".repeat(32),index:"0x0"},capacity:10_000_000_000n,lock:owner,data:"0x"};
const fee=1000n;
const tx=ccc.Transaction.from({
  inputs:[{previousOutput:input.outPoint}],
  outputs:[{capacity:input.capacity-fee,lock:owner}],
  outputsData:["0x"],
});
const db=new DatabaseSync(":memory:");
try {
  const journal=exchangeReviewJournal(db,async()=>{throw Error("Expired approval may not access RPC");},genesis);
  const saved=journal.reserve({tx,inputs:[input],walletIndex:0,fee},owner,1000n);
  db.prepare("UPDATE phase23_review SET expires_at=0 WHERE id=?").run(saved.id);
  assert.equal((await journal.submit(saved.id,{stale:"approval"})).state,"expired");
} finally {db.close();}

const rawInputs=[{previous_output:{tx_hash:input.outPoint.txHash,index:"0x0"}}];
for(const test of [{chain:"pending",expected:"pending"},{chain:"unknown",expected:"unknown"}]){
  const seen:string[]=[];
  const read=async (method:string)=>{
    seen.push(method);
    if(method==="get_block_hash")return genesis;
    if(method==="get_transaction")return {tx_status:{status:test.chain}};
    if(method==="get_live_cell")return {status:"live"};
    throw Error("Unexpected RPC "+method);
  };
  assert.equal((await directExchangeReceipt(read,genesis,tx.hash(),rawInputs)).state,test.expected);
  assert(!seen.includes("send_transaction"));
}
console.log("Exchange approval expiry and direct receipt observation passed");
