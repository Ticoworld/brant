import {ccc} from '@ckb-ccc/core';
import {readFileSync,writeFileSync} from 'node:fs';

const args=Object.fromEntries(process.argv.slice(2).map((value,index)=>[value.startsWith('--')?value.slice(2):`value${index}`,value.startsWith('--')?process.argv[index+3]:value]));
const required=['rpc','genesis','init','omnilock-code'];
for(const name of required)if(!args[name])throw Error(`Missing --${name}`);
const rpcUrl=new URL(args.rpc);if(rpcUrl.protocol!=='http:'||!['127.0.0.1','localhost'].includes(rpcUrl.hostname))throw Error('RPC must be local HTTP');
const hash=/^0x[0-9a-f]{64}$/i;
for(const name of ['genesis','init','omnilock-code'])if(!hash.test(args[name]))throw Error(`Invalid ${name}`);
const request=async(method,params)=>{const response=await fetch(rpcUrl,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});const body=await response.json();if(body.error)throw Error(JSON.stringify(body.error));return body.result};
const genesisBlock=await request('get_block_by_number',['0x0']);if(genesisBlock.header.hash.toLowerCase()!==args.genesis.toLowerCase())throw Error('RPC genesis does not match requested genesis');
const row=await request('get_transaction',[args.init]);if(row?.tx_status?.status!=='committed'||row.transaction===undefined)throw Error('Initialization transaction is not committed');
if(ccc.Transaction.from((await import('@ckb-ccc/core/advanced')).cccA.JsonRpcTransformers.transactionTo(row.transaction)).hash().toLowerCase()!==args.init.toLowerCase())throw Error('Initialization transaction hash mismatch');
const bins={market:'market_smt',marker:'marker_candidate',ownerLock:'atomic_initializer',custody:'custody_smt',custodyMarker:'custody_marker',xudt:'xudt'};
const durable=process.env.BRANT_P13C_DURABLE_BUILD_DIR||'C:/Users/timot/AppData/Local/Brant-P13C/durable-build';
const nativeRoot=process.env.TRADE_NATIVE_ROOT||'C:/Users/timot/Desktop/2026/CKB/trade/labs/rebuild/native';
const paths={market:`${durable}/market_smt`,marker:`${durable}/marker_candidate`,ownerLock:`${durable}/atomic_initializer`,custody:`${durable}/custody_smt`,custodyMarker:`${durable}/custody_marker`,xudt:`${nativeRoot}/vendor/ickb/build/release/xudt`};
const hashes=Object.fromEntries(Object.entries(paths).map(([name,path])=>[name,ccc.hashCkb(readFileSync(path))]));
const fixture={};for(const dep of row.transaction.cell_deps){const point=dep.out_point;const live=await request('get_live_cell',[point,true]);if(!live.cell?.data?.content)continue;const dataHash=ccc.hashCkb(ccc.bytesFrom(live.cell.data.content));for(const [name,expected] of Object.entries(hashes))if(dataHash===expected)fixture[name]={outPoint:{txHash:point.tx_hash,index:point.index},dataHash};}
const secp=row.transaction.cell_deps.find(dep=>dep.dep_type==='dep_group');if(!secp)throw Error('Initialization transaction has no secp dep group');fixture.secp={outPoint:{txHash:secp.out_point.tx_hash,index:secp.out_point.index},dataHash:''};
for(const name of Object.keys(bins))if(!fixture[name])throw Error(`Missing pinned dependency ${name}`);
const output={genesis:args.genesis,endpoint:rpcUrl.toString(),initializationTransactionHash:args.init,omnilockCodePoint:{txHash:args['omnilock-code'],index:'0x0'},fixture};
const omniCode=await request('get_live_cell',[{tx_hash:output.omnilockCodePoint.txHash,index:output.omnilockCodePoint.index},true]);
if(!omniCode.cell?.data?.content)throw Error('OmniLock code outpoint is not live');
output.omnilockCodeHash=ccc.hashCkb(ccc.bytesFrom(omniCode.cell.data.content));
output.secpCodePoint={txHash:fixture.secp.outPoint.txHash,index:fixture.secp.outPoint.index};
const out=args.out||process.env.BRANT_ISOLATED_CONFIG;if(!out)throw Error('Missing --out or BRANT_ISOLATED_CONFIG');writeFileSync(out,JSON.stringify(output,null,2)+'\n');console.log(JSON.stringify(output,null,2));
