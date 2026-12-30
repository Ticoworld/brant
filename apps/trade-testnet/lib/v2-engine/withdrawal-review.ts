import { ccc } from '@ckb-ccc/core';
import { readFundingCell } from './funding.ts';
import { buildWithdrawal } from './withdrawal.ts';
import { selectTradeFunding, type FundingHint } from './multi-funding.ts';
import { discoverCustodyPair } from './lineage.ts';
import type { Cell } from './transaction.ts';
import {jqtMarket,pudgeJoyIdCandidateCodes} from './pudge-joyid-candidate-codes.ts';
import {PUDGE_GATE2_GENESIS} from './pudge-public-registry.ts';
import {isPudgeJoyIdMainKey,resolvePudgeJoyIdCandidate} from './pudge-joyid-candidate.ts';
import {isPudgeOmniLock,resolvePudgeOmniDeps} from './pudge-omnilock.ts';
import {changeCapacity} from './isolated-omnilock.ts';
type Rpc = (method:string,params:unknown[])=>Promise<unknown>;
type Config = {genesis:string;funding?:{txHash:string;index:string};deps:Record<string,ccc.CellDepLike>;format?:string;scripts?:Record<string,ccc.ScriptLike>};
const codes:Record<string,string>={custody_smt:'0xeb824875d13277957fbca6b683cfb20d7a3232de4d1737fe5a3a20dbad858000',custody_marker:'0x21c973369f41486cd7d45b6a8aac18894b0f8bab69aea1e023e6a639baa7eadc',xudt:'0x50bd8d6680b8b9cf98b73f3c08faf8b2a21914311954118ad6609be6e78a1b95'};
// Construct only from canonical replay and a wallet-owned plain funding cell.
export async function prepareWithdrawal(rpc:Rpc, config:Config, owner:string, quantity:bigint, walletLock?:ccc.Script, fundingHint?:FundingHint,protectedPoints?:Set<string>,walletClient?:ccc.Client) {
  const pudge=(config.format==='roveko-pudge-market-v1'||config.format==='brant-shared-pudge-market-v1');
  const response=await fetch(pudge?'/api/v2/pudge-proof':'/api/v2/proof',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({owner,side:'withdraw',quantity:quantity.toString(),...(pudge?{manifest:config}:{})})});
  if(!response.ok)throw Error(response.headers.get('content-type')?.startsWith('text/plain')?(await response.text()).slice(0,200):'Recovery proof unavailable');
  const body=await response.json();
  const p=body.proof;
  if(body.genesis!==config.genesis || p.side!=='withdraw' || p.quantity!==quantity.toString()) throw Error('Recovery identity mismatch');
  if(pudge){
    if(!config.scripts||body.token!==ccc.Script.from(config.scripts.token).hash()||body.market!==ccc.Script.from(config.scripts.market).hash())throw Error('Withdrawal market identity mismatch');
    const jqt=config.genesis===PUDGE_GATE2_GENESIS&&body.market===jqtMarket;
    const joy=Boolean(walletLock&&isPudgeJoyIdMainKey(walletLock));
    const omni=Boolean(walletLock&&isPudgeOmniLock(walletLock));
    if((joy||omni)&&(!jqt||!walletClient))throw Error('This wallet requires the verified JQT contract profile');
    if(!body.manifest||['market','marker','owner','custody','custodyMarker','token'].some(name=>ccc.Script.from(config.scripts![name]).hash()!==ccc.Script.from(body.manifest.scripts[name]).hash()))throw Error('Withdrawal proof script identity mismatch');
    if(!p.tip_outpoint?.tx_hash||!p.tip_outpoint?.index||!p.old_root||!p.new_root||typeof p.witness!=='string'||!config.scripts)throw Error('Pudge withdrawal proof is incomplete');
    const [genesis,points]=await Promise.all([rpc('get_block_hash',['0x0']),discoverCustodyPair(rpc,p.tip_outpoint)]);if(typeof genesis!=='string'||genesis.toLowerCase()!==config.genesis.toLowerCase())throw Error('Wrong Pudge network');

    const rows=await Promise.all(points.map(point=>rpc('get_live_cell',[point,true]))) as {status:string;cell:{output:{capacity:string;lock:{code_hash:string;hash_type:string;args:string};type:{code_hash:string;hash_type:string;args:string}|null};data:{content:string}}}[];
    if(rows.some(row=>row.status!=='live'||!row.cell))throw Error('Custody state changed; prepare again');
    const custodyHash=ccc.Script.from(config.scripts.custody).hash().toLowerCase();
    const tokenHash=ccc.Script.from(config.scripts.token).hash().toLowerCase();
    const markerHash=ccc.Script.from(config.scripts.custodyMarker).hash().toLowerCase();
    const scriptHash=(value:{code_hash:string;hash_type:string;args:string}|null)=>value?ccc.Script.from({codeHash:value.code_hash,hashType:value.hash_type as ccc.HashType,args:value.args}).hash().toLowerCase():'';
    if(scriptHash(rows[0].cell.output.lock)!==custodyHash||scriptHash(rows[0].cell.output.type)!==tokenHash||scriptHash(rows[1].cell.output.lock)!==custodyHash||scriptHash(rows[1].cell.output.type)!==markerHash)throw Error('Pudge custody identity mismatch');
    if(rows[0].cell.data.content.slice(34).toLowerCase()!==p.old_root.slice(2).toLowerCase())throw Error('Custody root changed; prepare again');
    const transform=(script:{code_hash:string;hash_type:string;args:string})=>({codeHash:script.code_hash,hashType:script.hash_type,args:script.args});
    const cells=rows.map((row,index)=>({outPoint:{txHash:points[index].tx_hash,index:points[index].index},capacity:BigInt(row.cell.output.capacity),lock:transform(row.cell.output.lock),type:row.cell.output.type?transform(row.cell.output.type):undefined,data:row.cell.data.content})) as [Cell,Cell];
    await Promise.all(( [['custody_smt',jqt?pudgeJoyIdCandidateCodes.custody:codes.custody_smt],['custody_marker',jqt?pudgeJoyIdCandidateCodes.custodyMarker:codes.custody_marker],['xudt',codes.xudt]] as const).map(async ([name,expected])=>{
      const dep=ccc.CellDep.from(config.deps[name]);
      const row=await rpc('get_live_cell',[{tx_hash:dep.outPoint.txHash,index:ccc.numToHex(dep.outPoint.index)},true]) as {status:string;cell?:{data:{content:string}}};
      if(dep.depType!=='code'||row.status!=='live'||!row.cell||ccc.hashCkb(row.cell.data.content).toLowerCase()!==expected)throw Error(`Unverified ${name} dependency`);
    }));
    const ownerScript=walletLock;
    if(!ownerScript||(!joy&&!omni&&(ownerScript.codeHash!=='0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8'||ownerScript.hashType!=='type'||ownerScript.args.length!==42)))throw Error('Withdrawal requires a supported CKB wallet');
    if(ownerScript.hash().toLowerCase()!==owner.toLowerCase())throw Error('Withdrawal requires a supported standard CKB wallet');
    const tokenType=ccc.Script.from(config.scripts.token);
    const rpcScript=(script:ccc.Script)=>({code_hash:script.codeHash,hash_type:script.hashType,args:script.args});
    let externalBalance=0n,cursor:string|undefined;
    for(let page=0;;page++){
      const result=await rpc('get_cells',[{script:rpcScript(ownerScript),script_type:'lock',script_search_mode:'exact',filter:{script:rpcScript(tokenType)},with_data:true},'asc','0x64',...(cursor?[cursor]:[])]) as {objects:{output:{lock:Parameters<typeof transform>[0];type:Parameters<typeof transform>[0]|null};output_data:string}[];last_cursor:string};
      for(const item of result.objects){
        if(scriptHash(item.output.lock)!==owner||scriptHash(item.output.type)!==tokenHash||!/^0x[0-9a-f]{32}$/i.test(item.output_data))throw Error('External token balance could not be verified');
        externalBalance+=BigInt('0x'+item.output_data.slice(2).match(/../g)!.reverse().join(''));
      }
      if(result.objects.length<100)break;
      if(page>=31||!result.last_cursor||result.last_cursor===cursor)throw Error('External token balance could not be verified');
      cursor=result.last_cursor;
    }
    const tokenOutput=ccc.CellOutput.from({capacity:0,lock:ownerScript,type:tokenType});
    const minimum=BigInt(tokenOutput.occupiedSize+16)*100_000_000n+1_000_000n;
    let secpHash='0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37';
    if(config.format==='brant-shared-pudge-market-v1'){
      const block=await rpc('get_block_by_number',['0x0']) as {header:{hash:string};transactions:{hash:string}[]};
      if(block.header.hash!==config.genesis||!block.transactions[1]?.hash)throw Error('Withdrawal genesis dependency mismatch');
      secpHash=block.transactions[1].hash;
    }
    const secp={outPoint:{txHash:secpHash,index:'0x0'},depType:'depGroup'} as const;
    const funding=await selectTradeFunding(rpc,ownerScript,minimum+changeCapacity(ownerScript),fundingHint,protectedPoints,config.genesis,jqt?jqtMarket:undefined);
    const walletDeps=joy?(await resolvePudgeJoyIdCandidate(walletClient!)).map(({dep})=>dep):omni?await resolvePudgeOmniDeps(walletClient!):[secp];
    const review=buildWithdrawal([...cells,funding],quantity,p.new_root,p.witness,1_000_000n,[...walletDeps,config.deps.custody_smt,config.deps.custody_marker,config.deps.xudt],config.genesis,owner);
    return {...review,externalAfter:externalBalance+quantity,internalAfter:BigInt(p.owner.balance)-quantity,inputs:[...cells,funding] as [Cell,Cell,Cell]};
  }
  if(!config.funding)throw Error('Withdrawal funding cell is unavailable');
  if(!['0x0','0x2'].includes(p.tip_outpoint.index)) throw Error('Recovery identity mismatch');
  const index=BigInt(p.tip_outpoint.index), points=[{tx_hash:p.tip_outpoint.tx_hash,index:p.tip_outpoint.index},{tx_hash:p.tip_outpoint.tx_hash,index:'0x'+(index+1n).toString(16)}];
  const rows=await Promise.all(points.map(point=>rpc('get_live_cell',[point,true]))) as {status:string;cell:{output:{capacity:string;lock:{code_hash:string;hash_type:string;args:string};type:{code_hash:string;hash_type:string;args:string}|null};data:{content:string}}}[];
  if(rows.some(r=>r.status!=='live'||!r.cell)) throw Error('Custody singleton spent; refresh proof');
  if(rows[0].cell.output.lock.code_hash.toLowerCase()!==codes.custody_smt || rows[0].cell.data.content.slice(34).toLowerCase()!==p.old_root.slice(2).toLowerCase()) throw Error('Custody script or root mismatch');
  const transform=(s:{code_hash:string;hash_type:string;args:string})=>({codeHash:s.code_hash,hashType:s.hash_type,args:s.args});
  const cells=rows.map((r,i)=>({outPoint:{txHash:points[i].tx_hash,index:points[i].index},capacity:BigInt(r.cell.output.capacity),lock:transform(r.cell.output.lock),type:r.cell.output.type?transform(r.cell.output.type):undefined,data:r.cell.data.content}));
  const funding=await readFundingCell(rpc,config.funding,owner);
  const block=await rpc('get_block_by_number',['0x0']) as {header:{hash:string};transactions:{hash:string}[]};
  if(block.header.hash.toLowerCase()!==config.genesis.toLowerCase() || !block.transactions[1]?.hash) throw Error('Wrong network');
  const names=['custody_smt','custody_marker','xudt'];
  for(const name of names){const dep=ccc.CellDep.from(config.deps[name]); const row=await rpc('get_live_cell',[{tx_hash:dep.outPoint.txHash,index:ccc.numToHex(dep.outPoint.index)},true]) as {status:string;cell?:{data:{content:string}}}; if(dep.depType!=='code'||row.status!=='live'||!row.cell||ccc.hashCkb(row.cell.data.content).toLowerCase()!==codes[name]) throw Error(`Unverified ${name} dependency`);}
  const deps:ccc.CellDepLike[]=[{outPoint:{txHash:block.transactions[1].hash,index:'0x0'},depType:'depGroup'},...names.map(n=>config.deps[n])];
  return buildWithdrawal([...cells,funding] as [Cell,Cell,Cell],quantity,p.new_root,p.witness,100000n,deps,config.genesis,owner);
}
