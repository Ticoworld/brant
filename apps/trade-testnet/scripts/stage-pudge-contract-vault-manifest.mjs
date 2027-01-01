import assert from "node:assert/strict";
import {readFileSync, writeFileSync} from "node:fs";
import {ccc} from "@ckb-ccc/core";
import {parseExchangeManifest, verifyExchangeManifest} from "../lib/v2-engine/exchange-manifest.ts";
import {contractVaultRpc as rpc} from "./pudge-contract-vault-rpc.mjs";

const [currentFile, receiptFile, candidateFile] = process.argv.slice(2);
assert(currentFile && receiptFile && candidateFile, "Pass the original manifest, confirmed custody receipt and new manifest path");
const original = parseExchangeManifest(JSON.parse(readFileSync(currentFile, "utf8")), "pudge");
const receipt = JSON.parse(readFileSync(receiptFile, "utf8"));
assert.equal(receipt.genesis, original.genesis);
const candidate = structuredClone(original);
const copies = receipt.cells.filter(cell => cell.family === "Phase 2");
assert.equal(copies.length, Object.keys(candidate.codes).length);
for (const [name, code] of Object.entries(candidate.codes)) {
  const [copy, duplicate] = copies.filter(cell => cell.name === name);
  assert(copy && !duplicate, "Missing or duplicate Phase 2 copy");
  assert(ccc.OutPoint.from(code.outPoint).eq(copy.outPoint));
  assert.equal(code.dataHash, copy.dataHash);
  assert.equal(copy.replacement.txHash, receipt.hash);
  assert.notEqual(code.outPoint.txHash, copy.replacement.txHash);
  code.outPoint = copy.replacement;
}

const status = (await rpc("get_transaction",[receipt.hash,"0x1"]))?.tx_status;
assert.equal(status?.status,"committed");
assert.equal(status.block_hash,receipt.blockHash);
assert.equal(status.block_number,receipt.blockNumber);
assert.equal(await rpc("get_block_hash",[receipt.blockNumber]),receipt.blockHash);

const next = parseExchangeManifest(candidate, "pudge");
await Promise.all([verifyExchangeManifest(rpc,original),verifyExchangeManifest(rpc,next)]);
await Promise.all(copies.map(async copy => {
  const {txHash,index} = copy.replacement;
  const live = await rpc("get_live_cell",[{tx_hash:txHash,index},true,true]);
  assert.equal(live.status,"live");
  const {lock, type} = live.cell.output;
  assert(!type);
  assert.equal(ccc.Script.from({codeHash:lock.code_hash,hashType:lock.hash_type,args:lock.args}).hash(),
    "0xb490e89c0621dd784159f1978a0533477dbbd03439557728f1053df1f5230574");
}));
writeFileSync(candidateFile,JSON.stringify(next,null,2)+"\n",{flag:"wx"});
console.log("Candidate Phase 2 manifest verified. Deploy or reconfigure only after consumer acceptance.");
