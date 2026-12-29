import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {JoyId} from '@ckb-ccc/joy-id';
import {UtxoGlobal} from '@ckb-ccc/utxo-global';
import {signReviewedJoyIdTransaction} from '../lib/v2-engine/pudge-joyid-candidate.ts';
import {verifyInitializationSignature} from '../lib/v2-engine/initialization-signature.ts';

const button=document.querySelector<HTMLButtonElement>('#open')!;
const status=document.querySelector('#status')!;
const details=document.querySelector('#details')!;
async function liveReview(){
  const r=await fetch('/review',{cache:'no-store'});
  const body=await r.json();
  if(!r.ok)throw Error(body.error||'Live JQT review unavailable');
  return body;
}
async function submitSigned(signed:ccc.Transaction){
  const response=await fetch('/submit',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(cccA.JsonRpcTransformers.transactionFrom(signed))});
  const result=await response.json();
  if(!response.ok)throw Error(result.error);
  status.textContent='Submitted '+result.hash+'. Waiting for canonical confirmation.';
}
function utxoSigner(client:ccc.Client){
  const signer=UtxoGlobal.getUtxoGlobalSigners(client).find(row=>row.signer instanceof UtxoGlobal.SignerCkb)?.signer;
  if(!(signer instanceof UtxoGlobal.SignerCkb)||typeof signer.provider?.signTransaction!=='function')throw Error('UTXO Global CKB extension unavailable');
  return signer;
}
async function setup(){
  const review=await liveReview();
  const acceptance=review.acceptance===true;
  const standard=review.wallet==='utxo-global';
  const walletName=standard?'UTXO Global':'JoyID';
  const withdrawal=review.side==='withdraw';
  const action=withdrawal?'Withdrawal':review.side==='sell'?'Sell':'Buy';
  const ckb=(amount:string)=>ccc.fixedPointToString(BigInt(amount))+' CKB';
  if(acceptance){
    document.title=`JQT ${action} approval`;
    document.querySelector('h1')!.textContent=document.title;
    document.querySelector('#mode')!.textContent=`Pudge Testnet · Sign and submit the approved ${action} with ${walletName}.`;
    button.textContent=`Open approved ${action} in ${walletName}`;
  }else if(standard){
    document.title='JQT UTXO Global rejection test';
    document.querySelector('h1')!.textContent=document.title;
    document.querySelector('#mode')!.textContent='Pudge Testnet · Reject the signing request in UTXO Global.';
    button.textContent='Open UTXO Global rejection prompt';
  }
  for(const [label,value] of [
    ['Market','JQT / CKB'],[withdrawal?'Withdrawal':acceptance?'Order':'Test order',withdrawal?review.quantity+' JQT to the JoyID address below':review.quantity+' JQT for '+ckb(review.amount)],
    ...(withdrawal?[['Token cell capacity',ckb(review.tokenCapacity)],['Plain change',ckb(review.change)]]:[]),
    ['Fee in review',ckb(review.fee)],[`${walletName} owner`,review.owner],['Transaction hash',review.hash],
  ]){
    const term=document.createElement('dt'),data=document.createElement('dd');
    term.textContent=label;data.textContent=value;details.append(term,data);
  }
  const client=new ccc.ClientPublicTestnet();
  const wallet=new JoyId.CkbSigner(client,acceptance?`Brant JQT ${action}`:'Brant JQT rejection test','','https://testnet.joyid.dev');
  const owner=(await ccc.Address.fromString(review.owner,client)).script;
  if(review.attempted){
    if(standard&&review.settlement?.state==='committed'){
      status.textContent=`Confirmed in Pudge block ${review.settlement.block}. ${ckb(review.settlement.net)} net. ${review.settlement.custody} JQT in custody.`;
      const walletStatus=document.createElement('p');
      walletStatus.setAttribute('role','status');
      button.after(walletStatus);
      button.textContent='Check connected UTXO Global account';
      button.disabled=false;
      button.onclick=async()=>{
        try{
          const signer=utxoSigner(client);
          if(await signer.provider.getNetwork()!=='nervos_testnet')throw Error('Switch to Pudge Testnet.');
          if(!await signer.isConnected())throw Error('Connect this site in UTXO Global.');
          const address=await signer.getRecommendedAddressObj();
          walletStatus.textContent=address.script.eq(owner)?`Reviewed account connected on Pudge: ${address}.`:`Different account connected: ${address}.`;
        }catch(error){walletStatus.textContent=error instanceof Error?error.message:'Could not check the wallet account.';}
      };
      return;
    }
    status.textContent='A submission attempt was recorded. Await canonical reconciliation.';
    return;
  }
  if(review.rejected){status.textContent=`${walletName} cancellation recorded. The reviewed transaction did not reach Pudge.`;return;}
  status.textContent=acceptance?`Approved ${action} verified. Review and confirm it in ${walletName}.`:`Ready to open ${walletName}. Reject the transaction signing prompt.`;
  button.disabled=false;
  button.onclick=async()=>{
    button.disabled=true;
    let signing=false;
    let localPopupRejected=false;
    const trackPopupDecision=(event:Event)=>{
      if((event.target as Element | null)?.closest('#joyid-block-dialog-reject'))localPopupRejected=true;
    };
    document.addEventListener('click',trackPopupDecision,true);
    try{
      const current=await liveReview();
      const tx=ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(current.transaction));
      if(tx.hash()!==review.hash||current.hash!==review.hash||current.acceptance!==acceptance||current.attempted)throw Error('Review changed or requires reconciliation');
      for(const [i,input] of tx.inputs.entries()){
        const cell=current.selected[i];
        if(!input.previousOutput.eq(cell.outPoint))throw Error('Reviewed input changed');
        input.cellOutput=ccc.CellOutput.from(cell);
        input.outputData=cell.data;
      }
      if(standard){
        const signer=utxoSigner(client);
        status.textContent=acceptance?'Connect the reviewed Pudge account.':'Connect the reviewed Pudge account, then reject the transaction signing prompt.';
        await signer.provider.connect();
        const checkAccount=async()=>{
          if(await signer.provider.getNetwork()!=='nervos_testnet'||!(await signer.getRecommendedAddressObj()).script.eq(owner))
            throw Error('Select the reviewed UTXO Global account on Pudge');
        };
        await checkAccount();
        const prepared=await signer.prepareTransaction(tx.clone());
        if(prepared.hash()!==tx.hash()||prepared.witnesses.length!==tx.witnesses.length||
          tx.witnesses.some((w,i)=>i!==4&&w!==prepared.witnesses[i]))throw Error('Wallet preparation changed the reviewed transaction or proof');
        status.textContent=acceptance?`Review the exact ${action} in UTXO Global, then sign.`:'Reject the transaction signing prompt in UTXO Global.';
        signing=true;
        const signed=await signer.signOnlyTransaction(prepared);
        if(acceptance){
          verifyInitializationSignature(tx,signed,current.selected,4,owner.hash());
          await checkAccount();
          await submitSigned(signed);
          return;
        }
        status.textContent='UTXO Global returned a signature. It was discarded. Repeat the test and reject in the wallet.';
        button.disabled=false;
        return;
      }
      if(!await wallet.isConnected()){
        status.textContent=acceptance?'Connect the reviewed JoyID account.':'Confirm the JoyID connection. Then cancel the transaction signing prompt.';
        await wallet.connect();
      }
      const [address,text]=await Promise.all([wallet.getAddressObj(),wallet.getIdentity()]);
      const identity=JSON.parse(text);
      if(!address.script.eq(owner)||identity.keyType!=='main_key'||
        !/^[0-9a-f]{128}$/i.test(identity.publicKey)||ccc.hashCkb('0x'+identity.publicKey).slice(2,42)!==owner.args.slice(6)){
        throw Error('JoyID connected a different account');
      }
      signing=true;
      if(acceptance){
        status.textContent=`Verify the ${action} in JoyID, then confirm with your passkey.`;
        const signed=await signReviewedJoyIdTransaction(wallet,tx,owner,withdrawal?2:4,async()=>{
          const next=await liveReview();
          if(!next.acceptance||next.attempted||next.hash!==review.hash)throw Error('Review changed or requires reconciliation');
        });
        await submitSigned(signed);
        return;
      }
      status.textContent='Cancel the transaction signing prompt in JoyID.';
      await wallet.signOnlyTransaction(tx);
      status.textContent='JoyID returned a signature. It was discarded. Repeat the test and cancel in JoyID.';
      button.disabled=false;
    }catch(error){
      const walletError=error as {code?:number|string;message?:string}|null;
      const message=walletError?.message||(String(walletError?.code)==='4001'?'User rejected the signing request':String(error));
      const rejected=standard?/reject|declin|denied|cancel/i.test(message):/reject|declin|denied|cancel|closed/i.test(message);
      if(!acceptance&&signing&&!localPopupRejected&&rejected){
        const response=await fetch('/rejection',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({hash:review.hash,message})});
        if(response.ok){status.textContent=`${walletName} cancelled the request. The live inputs are still available.`;return;}
      }
      status.textContent=localPopupRejected?'The browser pop-up request was dismissed. Open the JoyID prompt again.':message;
      if(acceptance){try{button.disabled=Boolean((await liveReview()).attempted);}catch{button.disabled=true;}}
      else button.disabled=false;
    }finally{
      document.removeEventListener('click',trackPopupDecision,true);
    }
  };
}
void setup().catch(error=>{status.textContent=error instanceof Error?error.message:'Rejection review unavailable';});
