import {PUDGE_GATE2_STAGE_TXS} from './pudge-public-registry.ts';
import {registeredRvkCustodyOutPoint} from './pudge-rvk-custody-dep.ts';

export const contractVaultPublication='0x44b14d5fa5befc27cbd31c771943f2150a5dabdd0bf5fba2571d8bda9c3f9030';
export const jqtCodePublication='0xbfa09c0f795c32a5d409b750f5c505f9ca4cb0b1d5685955dffb404ca1dae175';

/** Applied only to live execution pins. Historical transactions retain their
 * original dependency outpoints so their hashes can be reconstructed. */
export function vaultLegacyOutPoint(txHash:string,index:number){
  if(txHash===PUDGE_GATE2_STAGE_TXS.code){
    if(index===0)return registeredRvkCustodyOutPoint;
    if(index>=1&&index<=4)return {txHash:contractVaultPublication,index:'0x'+(11+index).toString(16)};
  }
  if(txHash===jqtCodePublication&&index>=0&&index<=4){
    return {txHash:contractVaultPublication,index:'0x'+(16+index).toString(16)};
  }
  return {txHash,index:'0x'+index.toString(16)};
}

export function liveLegacyOutPoint(txHash:string,index:number){
  if(process.env.BRANT_LEGACY_CONTRACT_VAULT==='1'||txHash===PUDGE_GATE2_STAGE_TXS.code&&index===0){
    return vaultLegacyOutPoint(txHash,index);
  }
  return {txHash,index:'0x'+index.toString(16)};
}
