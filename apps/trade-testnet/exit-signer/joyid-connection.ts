import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {JoyId} from '@ckb-ccc/joy-id';
import {bindHostedJoyIdSigner,bindIsolatedJoyIdMainKey} from '../lib/v2-engine/isolated-joyid-main-key.ts';

const button = document.querySelector<HTMLButtonElement>('#connect')!;
const approve = document.querySelector<HTMLButtonElement>('#approve')!;
const status = document.querySelector('#status')!;
const details = document.querySelector('#details')!;
const show = (label: string, value: string) => {
  const term = document.createElement('dt');
  const content = document.createElement('dd');
  term.textContent = label;
  content.textContent = value;
  details.append(term,content);
};

async function setup() {
  const response = await fetch('/profile',{cache:'no-store'});
  if (!response.ok) throw Error('The isolated fixture is unavailable.');
  const profile = await response.json();
  const client = new ccc.ClientPublicTestnet();
  const known = await client.getKnownScript(ccc.KnownScript.JoyId);
  show('Isolated CKB genesis',profile.genesis);
  show('Isolated JoyID lock Type ID',profile.lockCodeHash);
  const wallet = new JoyId.CkbSigner(client,'Brant isolated acceptance','','https://testnet.joyid.dev');
  const reviewResponse = await fetch('/review',{cache:'no-store'});
  if (reviewResponse.ok) {
    const review = await reviewResponse.json();
    const tx = ccc.Transaction.from(cccA.JsonRpcTransformers.transactionTo(review.rpcTransaction));
    if(tx.hash()!==review.hash || review.genesis!==profile.genesis)throw Error('The isolated Buy review changed.');
    show('Isolated market','ATM / CKB · '+review.market);
    show('Isolated owner address',review.owner);
    show('Buy',review.quantity+' ATM for '+ccc.fixedPointToString(BigInt(review.amount))+' isolated CKB');
    show('Network fee',ccc.fixedPointToString(BigInt(review.fee))+' CKB');
    show('Transaction hash',review.hash);
    button.hidden=true;
    approve.hidden=false;
    approve.disabled=Boolean(review.signed);
    status.textContent = review.signed ? 'Signed Buy verified and saved.' : 'Review the Buy details before approving in JoyID.';
    approve.onclick=async()=>{
      approve.disabled=true;
      try {
        if (!await wallet.isConnected()) await wallet.connect();
        const signer=await bindHostedJoyIdSigner(wallet,known.codeHash,profile.lockCodeHash);
        if(new ccc.Address(signer.lock,'ckt').toString()!==review.owner)throw Error('The connected JoyID account differs from the reviewed owner.');
        status.textContent='Waiting for JoyID approval…';
        const signed=await signer.sign(tx,review.locks.map((lock:ccc.ScriptLike)=>ccc.Script.from(lock)));
        const saved=await fetch('/signed',{method:'POST',headers:{'content-type':'application/json'},
          body:JSON.stringify(cccA.JsonRpcTransformers.transactionFrom(signed))});
        if(!saved.ok)throw Error((await saved.json()).error||'The signed Buy could not be verified.');
        status.textContent='Signed Buy verified and saved.';
      } catch(error) {
        status.textContent=error instanceof Error?error.message:'JoyID approval failed.';
        approve.disabled=false;
      }
    };
    return;
  }
  if(reviewResponse.status!==404)throw Error('The prepared Buy is no longer ready.');
  status.textContent = 'Ready to connect a JoyID Testnet main key.';
  button.disabled = false;
  button.onclick = async () => {
    button.disabled = true;
    status.textContent = 'Waiting for the JoyID Testnet connection…';
    try {
      await wallet.connect();
      const [address,identity] = await Promise.all([wallet.getAddressObj(),wallet.getIdentity()]);
      const key = JSON.parse(identity);
      const bound = bindIsolatedJoyIdMainKey(key,address.script,known.codeHash,profile.lockCodeHash);
      const saved = await fetch('/identity',{
        method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({hostedAddress:address.toString(),key,genesis:profile.genesis}),
      });
      if (!saved.ok) throw Error('The isolated identity could not be recorded.');
      show('Isolated owner address',new ccc.Address(bound.lock,'ckt').toString());
      status.textContent = 'JoyID main key bound to the isolated chain.';
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'JoyID connection failed.';
      button.disabled = false;
    }
  };
}

void setup().catch(error => {
  status.textContent = error instanceof Error ? error.message : 'Fixture verification failed.';
});
