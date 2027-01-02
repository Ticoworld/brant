import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {PUDGE_GATE2_GENESIS, PUDGE_GATE2_XUDT_DEP} from './pudge-public-registry.ts';
import {jqtMarket,pudgeJoyIdCandidateCodes as pins} from './pudge-joyid-candidate-codes.ts';
import {jqtCodePublication,liveLegacyOutPoint} from './pudge-contract-vault.ts';

const initialization='0x174f3d1e9e22694918fe9610a5969629a832f7d297d412fa91452550ba5abbc0';
const blockHash='0x712218adc520aaa93012b40a93d990e62addeda8e64068b15f49533286393061';
const token='0x483890a04c461bd2eed067b4c6050bdaa4802a82c33d2b50cea98d1865c7f65e';
const metadata={name:'Brant JoyID Qualification',ticker:'JQT',description:'',link:'',decimals:0};

export async function getJqtMarket(rpc:(method:string,params:unknown[])=>Promise<any>,genesis:string){
  if(process.env.BRANT_JQT_PREVIEW!=='1'||genesis!==PUDGE_GATE2_GENESIS)return null;
  const [network,row]=await Promise.all([rpc('get_block_hash',['0x0']),rpc('get_transaction',[initialization])]);
  const status=row?.tx_status;
  if(network!==genesis||status?.status!=='committed'||status.block_hash!==blockHash||
    await rpc('get_block_hash',[status.block_number])!==blockHash)throw Error('JQT initialization is not canonical');
  const tx=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(row.transaction));
  if(tx.hash()!==initialization||tx.inputs.length!==1||tx.outputs.length!==5)throw Error('JQT initialization differs');
  const payload=ccc.bytesFrom(tx.getWitnessArgs(0)!.outputType!);
  const view=new DataView(payload.buffer,payload.byteOffset,payload.byteLength);
  const owner=ccc.Script.fromBytes(payload.slice(view.getUint32(4,true),view.getUint32(8,true)));
  const scripts={market:tx.outputs[0].lock,marker:tx.outputs[1].type!,owner,token:tx.outputs[0].type!,
    custody:tx.outputs[2].lock,custodyMarker:tx.outputs[3].type!,markerData:tx.outputsData[1],custodyMarkerData:tx.outputsData[3]};
  if(scripts.market.hash()!==jqtMarket||scripts.token.hash()!==token||scripts.token.args!==owner.hash())throw Error('JQT script identity differs');
  const published=(index:number)=>({txHash:jqtCodePublication,index:ccc.numToHex(index)});
  const code=(script:ccc.Script,expected:string,outPoint:{txHash:string;index:string})=>{
    if(script.hashType!=='data1'||script.codeHash!==expected||
      !tx.cellDeps.some(dep=>dep.depType==='code'&&dep.outPoint.eq(outPoint)))throw Error('JQT executable identity differs');
    const live=outPoint.txHash===jqtCodePublication?liveLegacyOutPoint(jqtCodePublication,Number(outPoint.index)):outPoint;
    return {outPoint:live,dataHash:expected,depType:'code' as const};
  };
  const secp={outPoint:{txHash:'0xf8de3bb47d055cdf460d93a2a6e1b05f7432f9777c8c474abf4eec1d4aee5d37',index:'0x0'},
    dataHash:'',depType:'depGroup' as const};
  if(!tx.cellDeps.some(dep=>dep.depType==='depGroup'&&dep.outPoint.eq(secp.outPoint)))throw Error('JQT secp dependency differs');
  const codeDependencies={market:code(scripts.market,pins.market,published(0)),marker:code(scripts.marker,pins.marker,published(1)),
    custody:code(scripts.custody,pins.custody,published(2)),custodyMarker:code(scripts.custodyMarker,pins.custodyMarker,published(3)),
    ownerLock:code(owner,pins.initializer,published(4)),xudt:code(scripts.token,pins.xudt,PUDGE_GATE2_XUDT_DEP.outPoint),secp};
  const creatorLockHash=tx.outputs[4].lock.hash();
  const purchase={txHash:initialization,blockHash};
  return {market:jqtMarket,genesis,token,owner:creatorLockHash,metadata,receipts:[{stage:'atomic',state:'confirmed',...purchase}],logo:null,
    execution:{family:'atomic' as const,genesis,marketScriptHash:jqtMarket,routeId:jqtMarket,creatorLockHash,tokenTypeHash:token,
      scripts,stages:{purchase},dependencies:tx.cellDeps.map(dep=>dep.depType==='code'&&dep.outPoint.txHash===jqtCodePublication
        ?{depType:'code' as const,outPoint:liveLegacyOutPoint(jqtCodePublication,Number(dep.outPoint.index))}:dep),codeDependencies,
      initial:[0,1,2,3].map(index=>({tx_hash:initialization,index:ccc.numToHex(index)})),issuanceCapacityFloor:'30000000000',metadata}};
}
