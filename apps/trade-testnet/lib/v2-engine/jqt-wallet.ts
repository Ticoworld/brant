import {ccc} from '@ckb-ccc/core';
import {UtxoGlobal} from '@ckb-ccc/utxo-global';
import {PUDGE_GATE2_GENESIS} from './pudge-public-registry.ts';
import {isPudgeJoyIdMainKey,signPudgeJoyIdCandidateReview} from './pudge-joyid-candidate.ts';
import {verifyInitializationSignature} from './initialization-signature.ts';

export const jqtWritesEnabled=process.env.NEXT_PUBLIC_BRANT_JQT_TRADES==='1';

export async function jqtWallet(signer:ccc.Signer,owner:ccc.Script){
  if(!jqtWritesEnabled||(await signer.client.getHeaderByNumberNoCache(0))?.hash!==PUDGE_GATE2_GENESIS||
    !await signer.isConnected()||!(await signer.getRecommendedAddressObj()).script.eq(owner))throw Error('Connect a qualified wallet on Pudge Testnet');
  if(signer instanceof UtxoGlobal.SignerCkb&&await signer.provider.getNetwork()==='nervos_testnet'&&
    owner.codeHash==='0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8'&&owner.hashType==='type'&&/^0x[0-9a-f]{40}$/.test(owner.args))return 'utxo-global';
  if(signer.signType===ccc.SignerSignType.JoyId&&signer.type===ccc.SignerType.CKB&&isPudgeJoyIdMainKey(owner))return 'joyid';
  throw Error('JQT requires UTXO Global CKB or a JoyID Testnet main key');
}

export async function signJqtReview(signer:ccc.Signer,review:ccc.Transaction,inputs:{lock:unknown;type?:unknown;capacity:bigint;data:string}[],
  owner:ccc.Script,index:number,recheck:()=>Promise<void>){
  const profile=await jqtWallet(signer,owner);
  const tx=review.clone();
  tx.inputs.forEach((input,i)=>{
    input.cellOutput=ccc.CellOutput.from(inputs[i] as ccc.CellOutputLike);
    input.outputData=inputs[i].data as ccc.Hex;
  });
  const signed=profile==='joyid'
    ?await signPudgeJoyIdCandidateReview(signer.client,{
      getAddressObj:()=>signer.getRecommendedAddressObj(),
      getIdentity:()=>signer.getIdentity(),
      signOnlyTransaction:(reviewed)=>signer.signOnlyTransaction(reviewed),
    },tx,owner,index,recheck)
    :await signStandardReview();
  await jqtWallet(signer,owner);
  await recheck();
  const fee=inputs.reduce((sum,input)=>sum+input.capacity,0n)-signed.outputs.reduce((sum,output)=>sum+output.capacity,0n);
  if(signed.estimateFee(await signer.client.getFeeRate())>fee)throw Error('Signed transaction exceeds the reviewed network fee');
  return signed;

  async function signStandardReview(){
    await recheck();
    const prepared=await signer.prepareTransaction(tx);
    if(prepared.hash()!==review.hash()||prepared.witnesses.length!==review.witnesses.length||
      review.witnesses.some((w,i)=>i!==index&&w!==prepared.witnesses[i]))throw Error('Wallet changed reviewed transaction during preparation');
    const result=await signer.signOnlyTransaction(prepared);
    verifyInitializationSignature(review,result,inputs as {lock:ccc.ScriptLike}[],index,owner.hash());
    return result;
  }
}
