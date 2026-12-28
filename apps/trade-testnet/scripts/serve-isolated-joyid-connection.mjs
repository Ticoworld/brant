import {createServer} from 'node:http';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {bindIsolatedJoyIdMainKey,signReviewedJoyIdMainKey} from '../lib/v2-engine/isolated-joyid-main-key.ts';
import {verifyJoyIdDependencies} from './verify-p13c-joyid-dependencies.mjs';

const [, , directory, runtime, nodePort, port = '3164'] = process.argv;
if (!directory || !runtime || ![port,nodePort].every(value => /^\d{4,5}$/.test(value) && Number(value)<=65535) || nodePort===port) {
  throw Error('Expected <bundle-directory> <native-evidence.json> <isolated-rpc-port> [page-port]');
}
const origin = 'http://127.0.0.1:'+port;
const endpoint = 'http://127.0.0.1:'+nodePort;
const evidence = JSON.parse(readFileSync(runtime,'utf8'));
const rpc = async (method,params = []) => {
  const response = await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw Error('Isolated CKB RPC unavailable');
  const result = await response.json();
  if (result.error) throw Error('Isolated CKB RPC rejected '+method);
  return result.result;
};
const profile = await verifyJoyIdDependencies(rpc,evidence.genesis,{localGenesisTypes:true});
const init = evidence.receipts.find(row => row.label==='initialization')?.receipt?.transaction?.hash;
if (!/^0x[0-9a-f]{64}$/.test(init)) throw Error('Missing native initialization receipt');
const receipt = await rpc('get_transaction',[init]);
if (receipt?.tx_status?.status!=='committed' ||
    await rpc('get_block_hash',[receipt.tx_status.block_number])!==receipt.tx_status.block_hash) {
  throw Error('Isolated market initialization is not canonical');
}

const client = new ccc.ClientPublicTestnet();
const known = await client.getKnownScript(ccc.KnownScript.JoyId);
const identityFile = resolve(directory,'connected-identity.json');
const reviewFile = resolve(directory,'buy-review.json');
const signedFile = resolve(directory,'buy-signed.json');
const parseTx = raw => ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(raw));
async function checkReview() {
  const review = JSON.parse(readFileSync(reviewFile,'utf8'));
  const identity = JSON.parse(readFileSync(identityFile,'utf8'));
  const hosted = await ccc.Address.fromString(identity.hostedAddress,client);
  const owner = bindIsolatedJoyIdMainKey({keyType:'main_key',publicKey:identity.publicKey},hosted.script,known.codeHash,profile.lockCodeHash);
  const tx = parseTx(review.rpcTransaction);
  if (review.genesis!==profile.genesis || review.genesis!==await rpc('get_block_hash',['0x0']) ||
    review.owner!==new ccc.Address(owner.lock,'ckt').toString() || tx.hash()!==review.hash ||
    tx.inputs.length!==5 || tx.outputs.length!==5 || tx.headerDeps[0]!==review.genesis || review.side!=='buy' ||
    tx.outputs[0].lock.hash()!==review.market || !tx.outputs[4].lock.eq(owner.lock)) throw Error('Invalid isolated Buy review');
  const cells = await Promise.all(tx.inputs.map(async ({previousOutput})=>{
    const row = await rpc('get_live_cell',[{tx_hash:previousOutput.txHash,index:ccc.numToHex(previousOutput.index)},true]);
    if (row.status!=='live') throw Error('Reviewed input is no longer live');
    return row.cell;
  }));
  const fee = cells.reduce((sum,cell)=>sum+BigInt(cell.output.capacity),0n)-tx.outputs.reduce((sum,output)=>sum+output.capacity,0n);
  const amount = tx.outputs[0].capacity-BigInt(cells[0].output.capacity);
  const tokenCount = data=>Buffer.from(data.slice(2,34),'hex').readBigUInt64LE();
  if (fee!==BigInt(review.fee) || fee<0n || fee>1_000_000n || amount!==BigInt(review.amount) || amount<=0n ||
    tokenCount(cells[0].data.content)-tokenCount(tx.outputsData[0])!==BigInt(review.quantity)) throw Error('Reviewed Buy amounts changed');
  const locks = cells.map(cell=>ccc.Script.from(cccA.JsonRpcTransformers.scriptTo(cell.output.lock)));
  if (!locks[4].eq(owner.lock) || locks.slice(0,4).some(lock=>lock.eq(owner.lock))) throw Error('Reviewed owner input changed');
  const live = await verifyJoyIdDependencies(rpc,profile.genesis,{localGenesisTypes:true});
  if (live.dependencies.some(dep=>!tx.cellDeps.some(actual=>actual.depType===dep.depType&&actual.outPoint.eq(dep.outPoint)))) {
    throw Error('Reviewed JoyID dependencies changed');
  }
  return {review,tx,locks,owner};
}
const assets = new Map([
  ['/', ['text/html; charset=utf-8',readFileSync(join(directory,'index.html'))]],
  ['/signer.js',['text/javascript; charset=utf-8',readFileSync(join(directory,'signer.js'))]],
]);
createServer(async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if (req.headers.host!==new URL(origin).host) {
    res.writeHead(400).end();
    return;
  }
  const asset = req.method==='GET' && assets.get(req.url);
  if (asset) {
    res.writeHead(200,{'Content-Type':asset[0]}).end(asset[1]);
    return;
  }
  if (req.method==='GET' && req.url==='/profile') {
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({genesis:profile.genesis,lockCodeHash:profile.lockCodeHash}));
    return;
  }
  if (req.method==='GET' && req.url==='/review') {
    if (!existsSync(reviewFile)) {res.writeHead(404).end();return;}
    try {
      const {review,locks} = await checkReview();
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({...review,locks,signed:existsSync(signedFile)}));
    } catch {
      res.writeHead(409).end();
    }
    return;
  }
  if (req.method==='POST' && req.url==='/signed' && req.headers.origin===origin) {
    try {
      let body='';
      for await (const chunk of req) {
        body+=chunk;
        if(body.length>32000)throw Error('Signed Buy is too large');
      }
      const submitted=parseTx(JSON.parse(body));
      const {tx,locks,owner}=await checkReview();
      const witness=ccc.bytesFrom(submitted.getWitnessArgs(4).lock);
      if (witness[0]!==1) throw Error('Expected a JoyID main-key witness');
      const verified=await signReviewedJoyIdMainKey(tx,locks,owner,async()=>({
        alg:-7,signature:Buffer.from(witness.slice(65,129)).toString('base64url'),
        message:Buffer.from(witness.slice(129)).toString('base64url'),
      }));
      if (submitted.toHex()!==verified.toHex()) throw Error('Wallet changed the reviewed transaction');
      await rpc('estimate_cycles',[cccA.JsonRpcTransformers.transactionFrom(verified)]);
      writeFileSync(signedFile,JSON.stringify(cccA.JsonRpcTransformers.transactionFrom(verified),null,2)+'\n',{flag:'wx'});
      res.writeHead(204).end();
    } catch(error) {
      const message = error instanceof Error ? error.message : 'JoyID signature verification failed';
      res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({error:message}));
    }
    return;
  }
  if (req.method==='POST' && req.url==='/identity' && req.headers.origin===origin) {
    try {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length>4096) throw Error('Identity is too large');
      }
      const {hostedAddress,key,genesis} = JSON.parse(body);
      if (genesis!==profile.genesis || await rpc('get_block_hash',['0x0'])!==genesis) throw Error('Fixture changed');
      const address = await ccc.Address.fromString(hostedAddress,client);
      if (address.prefix!=='ckt') throw Error('Expected a JoyID Testnet address');
      const bound = bindIsolatedJoyIdMainKey(key,address.script,known.codeHash,profile.lockCodeHash);
      writeFileSync(identityFile,JSON.stringify({
        genesis,initialization: init,hostedAddress:address.toString(),publicKey:key.publicKey,
        isolatedAddress:new ccc.Address(bound.lock,'ckt').toString(),isolatedOwner:bound.lock.hash(),
      },null,2)+'\n',{flag:'wx'});
      res.writeHead(204).end();
    } catch {
      res.writeHead(400).end();
    }
    return;
  }
  res.writeHead(404).end();
}).listen(Number(port),'127.0.0.1',() => console.log(origin));
