import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {bindIsolatedJoyIdMainKey} from '../lib/v2-engine/isolated-joyid-main-key.ts';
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
