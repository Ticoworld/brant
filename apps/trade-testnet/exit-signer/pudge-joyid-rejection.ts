import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {JoyId} from '@ckb-ccc/joy-id';

const button=document.querySelector<HTMLButtonElement>('#open')!;
const status=document.querySelector('#status')!;
const details=document.querySelector('#details')!;
async function liveReview(){
  const r=await fetch('/review',{cache:'no-store'});
  const body=await r.json();
  if(!r.ok)throw Error(body.error||'Live JQT review unavailable');
  return body;
}
async function setup(){
  const review=await liveReview();
  for(const [label,value] of [
    ['Market','JQT / CKB'],['Test order',review.quantity+' JQT for '+ccc.fixedPointToString(BigInt(review.amount))+' CKB'],
    ['Fee in review',ccc.fixedPointToString(BigInt(review.fee))+' CKB'],['JoyID owner',review.owner],['Transaction hash',review.hash],
  ]){
    const term=document.createElement('dt'),data=document.createElement('dd');
    term.textContent=label;data.textContent=value;details.append(term,data);
  }
  const client=new ccc.ClientPublicTestnet();
  const wallet=new JoyId.CkbSigner(client,'Brant JQT rejection test','','https://testnet.joyid.dev');
  const owner=(await ccc.Address.fromString(review.owner,client)).script;
  if(review.rejected){status.textContent='JoyID cancellation recorded. The reviewed transaction did not reach Pudge.';return;}
  status.textContent='Ready to open JoyID. Cancel the transaction signing prompt.';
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
      if(tx.hash()!==review.hash||current.hash!==review.hash)throw Error('Review changed');
      if(!await wallet.isConnected()){
        status.textContent='Confirm the JoyID connection. Then cancel the transaction signing prompt.';
        await wallet.connect();
      }
      const [address,text]=await Promise.all([wallet.getAddressObj(),wallet.getIdentity()]);
      const identity=JSON.parse(text);
      if(!address.script.eq(owner)||identity.keyType!=='main_key'||
        !/^[0-9a-f]{128}$/i.test(identity.publicKey)||ccc.hashCkb('0x'+identity.publicKey).slice(2,42)!==owner.args.slice(6)){
        throw Error('JoyID connected a different account');
      }
      for(const [i,input] of tx.inputs.entries()){
        const cell=current.selected[i];
        if(!input.previousOutput.eq(cell.outPoint))throw Error('Reviewed input changed');
        input.cellOutput=ccc.CellOutput.from(cell);
        input.outputData=cell.data;
      }
      // The supported raw transaction route handles the owner's full public
      // lock. This page deliberately has no send, export or signing relay.
      signing=true;
      status.textContent='Cancel the transaction signing prompt in JoyID.';
      await wallet.signOnlyTransaction(tx);
      status.textContent='JoyID returned a signature. It was discarded. Repeat the test and cancel in JoyID.';
      button.disabled=false;
    }catch(error){
      const message=error instanceof Error?error.message:String(error);
      if(signing&&!localPopupRejected&&/reject|declin|denied|cancel|closed/i.test(message)){
        const response=await fetch('/rejection',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({hash:review.hash,message})});
        if(response.ok){status.textContent='JoyID cancelled the request. The live inputs are still available.';return;}
      }
      status.textContent=localPopupRejected?'The browser pop-up request was dismissed. Open the JoyID prompt, allow the pop-up, then cancel inside JoyID.':message;
      button.disabled=false;
    }finally{
      document.removeEventListener('click',trackPopupDecision,true);
    }
  };
}
void setup().catch(error=>{status.textContent=error instanceof Error?error.message:'Rejection review unavailable';});
