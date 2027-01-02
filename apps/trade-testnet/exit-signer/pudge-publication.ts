import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {UtxoGlobal} from '@ckb-ccc/utxo-global';
import {verifyInitializationSignature} from '../lib/v2-engine/initialization-signature.ts';

const client=new ccc.ClientPublicTestnet({url:'https://testnet.ckb.dev/',fallbacks:[]});
const connect=document.querySelector<HTMLButtonElement>('#connect')!;
const sign=document.querySelector<HTMLButtonElement>('#sign')!;
const status=document.querySelector('#status')!;
async function check(){
  const response=await fetch('/review',{cache:'no-store'});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'Approved review unavailable');
  return data;
}
async function setup(){
  const review=await check();
  const initialization=review.operation==='initialization';
  const operation=initialization?'initialization':'publication';
  const contractVault=Array.isArray(review.codeCells);
  if(initialization){
    document.title='JQT initialization signing';
    document.querySelector('h1')!.textContent='JQT initialization signing';
    sign.textContent='Sign and submit approved initialization';
  }
  const tx=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(review.transaction));
  if(tx.hash()!==review.hash)throw Error('Publication hash changed');
  const owner=await ccc.Address.fromString(review.funder,client);
  const details=document.querySelector('#review')!;
  for(const [label,value] of [
    ['Network','Pudge Testnet'],['Approved hash',review.hash],['Funding account',review.funder],
    ...(contractVault ? [['Contract Vault',review.custodyAddress],[review.contractsLabel??'Contracts to copy',String(review.codeCells.length)]] : []),
    [initialization?'Market and custody capacity':'Code capacity',ccc.fixedPointToString(BigInt(review.codeCapacity))+' CKB'],
    ['Network fee',ccc.fixedPointToString(BigInt(review.fee))+' CKB'],
    ['Returned change',ccc.fixedPointToString(BigInt(review.change))+' CKB'],
  ]){
    const term=document.createElement('dt'),description=document.createElement('dd');
    term.textContent=label;description.textContent=value;details.append(term,description);
  }
  if(contractVault){
    const list=document.querySelector('#code-cells');
    for(const cell of review.codeCells){
      const item=document.createElement('li');
      item.textContent=cell.family+' · '+cell.name+' · '+cell.outPoint.txHash+':'+cell.outPoint.index+' · '+cell.dataHash;
      list?.append(item);
    }
  }
  if(review.attempted){
    status.textContent=review.message ? review.message+' '+review.hash : 'Transaction attempt recorded. Check canonical settlement before any retry.';
    return;
  }
  status.textContent='Approved transaction verified. Connect the funding wallet.';
  connect.disabled=false;
  connect.onclick=async()=>{
    connect.disabled=true;
    try{
      const wallet=UtxoGlobal.getUtxoGlobalSigners(client).find(row=>row.signer instanceof UtxoGlobal.SignerCkb)?.signer;
      if(!(wallet instanceof UtxoGlobal.SignerCkb)||typeof wallet.provider?.signTransaction!=='function')throw Error('UTXO Global CKB extension unavailable');
      await wallet.provider.connect();
      const verifyWallet=async()=>{
        if(await wallet.provider.getNetwork()!=='nervos_testnet'||!(await wallet.getRecommendedAddressObj()).script.eq(owner.script)) {
          throw Error('Select the reviewed funding account on Pudge');
        }
      };
      await verifyWallet();
      sign.disabled=false;
      status.textContent='Funding wallet connected. Ready for the exact '+operation+' signature.';
      sign.onclick=async()=>{
        sign.disabled=true;
        try{
          const fresh=await check();
          if(fresh.hash!==review.hash||fresh.attempted)throw Error('Approved review changed or requires reconciliation');
          await verifyWallet();
          const walletReview=tx.clone();
          for(const [i,input] of walletReview.inputs.entries()){
            const funding=fresh.selected[i];
            if(!funding||!input.previousOutput.eq(funding.outPoint))throw Error('Reviewed funding metadata changed');
            input.cellOutput=ccc.CellOutput.from({lock:owner.script,capacity:funding.capacity});
            input.outputData='0x';
          }
          status.textContent='Review and sign the exact transaction in UTXO Global.';
          const signed=await wallet.signOnlyTransaction(walletReview);
          verifyInitializationSignature(tx,signed,tx.inputs.map(()=>({lock:owner.script})),0,owner.script.hash());
          await verifyWallet();
          const result=await fetch('/submit',{method:'POST',headers:{'content-type':'application/json'},
            body:JSON.stringify(cccA.JsonRpcTransformers.transactionFrom(signed))});
          const body=await result.json();
          if(!result.ok)throw Error(body.error);
          status.textContent='Submitted '+body.hash+'. Awaiting canonical confirmation.';
        }catch(error){
          status.textContent=error instanceof Error?error.message:'Wallet action failed';
          try{sign.disabled=Boolean((await check()).attempted);}catch{sign.disabled=true;}
        }
      };
    }catch(error){status.textContent=error instanceof Error?error.message:'Wallet connection failed';connect.disabled=false;}
  };
}
void setup().catch(error=>{status.textContent=error instanceof Error?error.message:'Publication verification failed';});
