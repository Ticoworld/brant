import {ccc} from '@ckb-ccc/core';
import {PUDGE_GATE2_GENESIS} from './pudge-public-registry.ts';

export const pudgeOmniCode='0xf329effd1c475a2978453c8600e1eaf0bc2087ee093c3ee64cc96ec6847752cb';
const omniData='0x6b29b6f10346b43c540e53806ba88ba0fe3a0c3a29d7448ef555840c8f8318fa';
const secpData='0x9799bee251b975b82c45a02154ce28cec89c5853ecc14d12b7b8cccfc19e0af4';
const secpCodeData='0x709f3fda12f561cfacf92273c57a98fede188a3f1a59b1f888d113f9cce08649';
const secpType='0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8';

export function isPudgeOmniLock(lock:{codeHash:string;hashType:string;args:string}){
 return lock.codeHash===pudgeOmniCode&&lock.hashType==='type'&&/^0x12[0-9a-f]{40}00$/i.test(lock.args);
}

export async function resolvePudgeOmniDeps(client:ccc.Client){
 if((await client.getHeaderByNumberNoCache(0))?.hash!==PUDGE_GATE2_GENESIS)throw Error('Expected canonical Pudge genesis');
 const known=await client.getKnownScript(ccc.KnownScript.OmniLock);
 if(known.codeHash!==pudgeOmniCode||known.hashType!=='type')throw Error('Unexpected public OmniLock identity');
 const deps=await client.getCellDeps(...known.cellDeps);
 const [group,code]=deps;
 if(deps.length!==2||group.depType!=='depGroup'||code.depType!=='code')throw Error('Unexpected public OmniLock dependencies');
 const [groupCell,codeCell]=await Promise.all([client.getCellLive(group.outPoint,true),client.getCellLive(code.outPoint,true)]);
 if(!codeCell||codeCell.cellOutput.type?.hash()!==pudgeOmniCode||ccc.hashCkb(codeCell.outputData)!==omniData)throw Error('Public OmniLock executable differs from the contract pin');
 const bytes=ccc.bytesFrom(groupCell?.outputData??'0x');
 if(bytes.length!==76||new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0,true)!==2)throw Error('Unexpected public OmniLock secp group');
 const members=await Promise.all([4,40].map(offset=>client.getCellLive(ccc.OutPoint.fromBytes(bytes.slice(offset,offset+36)),true)));
 if(!members.some(cell=>cell&&!cell.cellOutput.type&&ccc.hashCkb(cell.outputData)===secpData)||
    !members.some(cell=>cell?.cellOutput.type?.hash()===secpType&&ccc.hashCkb(cell.outputData)===secpCodeData))throw Error('Public OmniLock secp pins differ');
 return deps;
}
