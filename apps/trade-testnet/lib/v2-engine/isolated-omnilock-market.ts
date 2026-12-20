import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {marketNetwork} from './market-network-server.ts';
import {isolatedOmni} from './isolated-omnilock.ts';

export const isolatedInitialization='0xe4980356eadc4de3fe6f42cea44e91c8fbaa4270a87b065b92fa078ddedc28af';

/** Admit only the captured P1.3-B receipt on the configured disposable chain. */
export async function getIsolatedOmniMarket(rpc:(method:string,params:unknown[])=>Promise<any>){
  const network=marketNetwork();
  if(!network.fixture||!network.initializationTransactionHash||
     process.env.BRANT_ISOLATED_OMNI!=='1')return null;
  const initialization=network.initializationTransactionHash;
  const row=await rpc('get_transaction',[initialization]);
  const status=row?.tx_status;
  if(status?.status!=='committed'||await rpc('get_block_hash',[status.block_number])!==status.block_hash||
     await rpc('get_block_hash',['0x0'])!==network.genesis)throw Error('Isolated market receipt is unavailable');
  const tx=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(row.transaction));
  if(tx.hash()!==initialization)throw Error('Isolated initialization changed');
  const payload=ccc.bytesFrom(tx.getWitnessArgs(0)!.outputType!);
  const view=new DataView(payload.buffer,payload.byteOffset,payload.byteLength);
  const owner=ccc.Script.fromBytes(payload.slice(view.getUint32(4,true),view.getUint32(8,true)));
  const scripts={market:tx.outputs[0].lock,marker:tx.outputs[1].type!,owner,
    token:tx.outputs[0].type!,custody:tx.outputs[2].lock,custodyMarker:tx.outputs[3].type!,
    markerData:tx.outputsData[1],custodyMarkerData:tx.outputsData[3]};
  const pins={market:scripts.market,marker:scripts.marker,ownerLock:owner,
    custody:scripts.custody,custodyMarker:scripts.custodyMarker,xudt:scripts.token};
  const codeDependencies=network.fixture;
  if(scripts.market.codeHash!==isolatedOmni.marketCode||scripts.custody.codeHash!==isolatedOmni.custodyCode||
    Object.entries(pins).some(([name,script])=>{
      const dep=codeDependencies[name as keyof typeof pins];
      return script.hashType!=='data1'||script.codeHash!==dep.dataHash||
        !tx.cellDeps.some(actual=>actual.depType==='code'&&actual.outPoint.eq(dep.outPoint));
    }))throw Error('Isolated market code identity differs');
  const market=scripts.market.hash(),token=scripts.token.hash();
  const creatorLockHash=ccc.hexFrom(ccc.bytesFrom(tx.witnesses[tx.inputs.length]).slice(12,44));
  const metadata={name:'Atomic fixture',ticker:'ATM',description:'Isolated OmniLock acceptance market',link:'',decimals:0};
  const receipt={txHash:tx.hash(),blockHash:status.block_hash};
  const receipts=[{stage:'atomic',state:'confirmed',...receipt}];
  return {market,genesis:network.genesis,token,owner:creatorLockHash,metadata,receipts,logo:null,
    execution:{family:'atomic' as const,genesis:network.genesis,marketScriptHash:market,routeId:market,creatorLockHash,
      tokenTypeHash:token,scripts,stages:{purchase:receipt},dependencies:tx.cellDeps,codeDependencies,
      initial:[0,1,2,3].map(index=>({tx_hash:tx.hash(),index:ccc.numToHex(index)})),
      issuanceCapacityFloor:'30000000000',metadata}};
}
