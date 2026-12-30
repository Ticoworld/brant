import {ccc} from '@ckb-ccc/core';

const isolatedEnvValues = {
  GENESIS: process.env.NEXT_PUBLIC_BRANT_ISOLATED_GENESIS,
  OMNILOCK_CODE_HASH: process.env.NEXT_PUBLIC_BRANT_ISOLATED_OMNILOCK_CODE_HASH,
  OMNILOCK_CODE_TX: process.env.NEXT_PUBLIC_BRANT_ISOLATED_OMNILOCK_CODE_TX,
  OMNILOCK_CODE_INDEX: process.env.NEXT_PUBLIC_BRANT_ISOLATED_OMNILOCK_CODE_INDEX,
  SECP_TX: process.env.NEXT_PUBLIC_BRANT_ISOLATED_SECP_TX,
  SECP_INDEX: process.env.NEXT_PUBLIC_BRANT_ISOLATED_SECP_INDEX,
};
const isolatedEnv = (name: string) => isolatedEnvValues[name as keyof typeof isolatedEnvValues];
const isolatedHash = (name: string, fallback: string) => {
  const value = isolatedEnv(name);
  return value && /^0x[0-9a-f]{64}$/i.test(value) ? value : fallback;
};
const isolatedPoint = (name: string, fallback: {txHash: string; index: string}) => ({
  txHash: isolatedHash(`${name}_TX`, fallback.txHash),
  index: isolatedEnv(`${name}_INDEX`) || fallback.index,
});

export const isolatedOmni = {
  genesis: isolatedHash('GENESIS', '0xe2924e67146db15d48fd7107f6a3d11d87daefac442251abe5a615a191467b6c'),
  codeHash: isolatedHash('OMNILOCK_CODE_HASH', '0x6b29b6f10346b43c540e53806ba88ba0fe3a0c3a29d7448ef555840c8f8318fa'),
  codePoint: isolatedPoint('OMNILOCK_CODE', {txHash: '0x55853e28a9c76293dd038ab57f2b03c7f3fa539b0e69af197f90631c47e9069b', index: '0x0'}),
  secpPoint: isolatedPoint('SECP', {txHash: '0xcedf83e29d3ba696a8a9547565bdd61dad498281e951933b95adf90f25221929', index: '0x0'}),
  marketCode: '0x492a34f1105f9f68de8abb48adc9729af7d9a091b92837a5f4485f42a72c0160',
  custodyCode: '0x6a76967c4c1765b25f1e1c7124cdfc1071f0ae21832a43b214d0e69fe77ea467',
} as const;

export function isIsolatedOmni(lock:{codeHash:string;hashType:string;args:string}, genesis:string){
  return genesis===isolatedOmni.genesis && isPinnedOmniLock(lock);
}

export function isPinnedOmniLock(lock:{codeHash:string;hashType:string;args:string}){
  return lock.codeHash===isolatedOmni.codeHash &&
    lock.hashType==='data1' && /^0x12[0-9a-f]{40}00$/i.test(lock.args);
}

export function changeCapacity(lock:ccc.ScriptLike){
  return BigInt(ccc.CellOutput.from({lock}).occupiedSize)*100_000_000n;
}

export const isolatedOmniDep=ccc.CellDep.from({outPoint:isolatedOmni.codePoint,depType:'code'});

export class IsolatedOmniClient extends ccc.ClientPublicTestnet {
  constructor(){super({url:process.env.NEXT_PUBLIC_BRANT_ISOLATED_RPC_URL||'http://127.0.0.1:19234/',fallbacks:[]});}
  private async getIsolatedSecpDep(){
    const genesis=await this.getBlockByNumber(0);
    const group=genesis?.transactions[1];
    if(genesis?.header.hash!==isolatedOmni.genesis||group?.hash()!==isolatedOmni.secpPoint.txHash||
       BigInt(isolatedOmni.secpPoint.index)!==0n)throw Error('Isolated genesis secp dependency does not match the fixture');
    const live=await this.getCellLive(isolatedOmni.secpPoint,true);
    if(!live?.outputData||live.outputData!==group.outputsData[0])throw Error('Isolated genesis secp dependency is unavailable');
    return {cellDep:ccc.CellDep.from({outPoint:isolatedOmni.secpPoint,depType:'depGroup'})};
  }
  override async getKnownScript(script:ccc.KnownScript){
    if(script===ccc.KnownScript.Secp256k1Blake160){
      const standard=await super.getKnownScript(script);
      return {...standard,cellDeps:[await this.getIsolatedSecpDep()]};
    }
    // CCC checks for this legacy script when preparing EVM transactions.
    // The isolated profile admits only the pinned OmniLock inputs.
    if(script===ccc.KnownScript.PWLock)return {
      codeHash:'0x58c5f491aba6d61678b7cf7edf4910b1f5e00ec0cde2f42e0abb4fd9aff25a63' as const,
      hashType:'type' as const,cellDeps:[],
    };
    if(script!==ccc.KnownScript.OmniLock)return super.getKnownScript(script);
    const live=await this.getCellLive(isolatedOmni.codePoint,true);
    if(!live?.outputData||ccc.hashCkb(live.outputData)!==isolatedOmni.codeHash)throw Error('Pinned OmniLock executable unavailable');
    return {codeHash:isolatedOmni.codeHash,hashType:'data1' as const,cellDeps:[
      await this.getIsolatedSecpDep(),
      {cellDep:isolatedOmniDep.clone()},
    ]};
  }
}

export async function verifyIsolatedOmniSignature(reviewed:ccc.Transaction,signed:ccc.Transaction,owner:ccc.Script,index:number,client:ccc.Client){
  if(!isIsolatedOmni(owner,isolatedOmni.genesis)||await client.getHeaderByNumber(0).then(h=>h?.hash)!==isolatedOmni.genesis)throw Error('Unexpected isolated OmniLock identity');
  await verifyOmniSignature(reviewed,signed,owner,index,client);
}

export async function verifyOmniSignature(reviewed:ccc.Transaction,signed:ccc.Transaction,owner:ccc.Script,index:number,client:ccc.Client){
  if(signed.hash()!==reviewed.hash()||signed.witnesses.length!==reviewed.witnesses.length||
    signed.witnesses.some((w,i)=>i!==index&&w!==reviewed.witnesses[i]))throw Error('Wallet changed the OmniLock transaction review');
  const witness=signed.getWitnessArgs(index),original=reviewed.getWitnessArgs(index);
  const lock=witness?.lock;
  if(!lock||!/^0x5500000010000000550000005500000041000000[0-9a-f]{130}$/i.test(lock)||
     witness.inputType!==original?.inputType||witness.outputType!==original?.outputType)throw Error('Invalid OmniLock witness');
  const placeholder=reviewed.clone();
  await placeholder.prepareSighashAllWitness(owner,85,client);
  const info=await placeholder.getSignHashInfo(owner,client);
  const signature=ccc.hexFrom('0x'+lock.slice(42));
  if(info?.position!==index||!ccc.verifyMessageEvmPersonal('CKB transaction: '+info.message,signature,'0x'+owner.args.slice(4,-2)))throw Error('OmniLock signature belongs to a different account');
}
