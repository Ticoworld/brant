import assert from 'node:assert/strict';
import {ccc} from '@ckb-ccc/core';
import {JoyId} from '@ckb-ccc/joy-id';
import {decodeSearch,DappRequestType} from '@joyid/common';
import {signReviewedJoyIdTransaction} from '../lib/v2-engine/pudge-joyid-candidate.ts';

/** Simulate the provider at the popup boundary of the installed CCC signer.
 * This does not open or post messages to a real JoyID page. */
export async function signThroughJoyIdRawFixture({transaction,inputs,owner,publicKey,reply,check}) {
  assert(!globalThis.window && !globalThis.location);
  const origin='https://joyid-fixture.test';
  const address=new ccc.Address(owner,'ckt');
  const cellClient=new ccc.ClientPublicTestnet({url:'http://127.0.0.1:1',fallbacks:[]});
  cellClient.getCell=async point=>{
    const match=inputs.find(input=>ccc.OutPoint.from(point).eq(input.outPoint));
    assert(match,'Requested input must be in the fixture');
    return ccc.Cell.from({outPoint:match.outPoint,cellOutput:match,outputData:match.data});
  };
  const signer=new JoyId.CkbSigner(cellClient,'Brant local test','',origin,undefined,{
    async get(){return {address:address.toString(),keyType:'main_key',publicKey};},
    async set(){assert.fail('Fixture signer cannot modify a wallet connection');},
  });
  const indices=inputs.flatMap((input,i)=>owner.eq(input.lock)?[i]:[]);
  assert.equal(indices.length,1);
  let onMessage,popupError;
  const popup={closed:false,close(){this.closed=true;}};
  popup.location={
    set href(value){
      setImmediate(async()=>{
        try {
          const url=new URL(value);
          assert.equal(url.origin,origin);
          assert.equal(url.pathname,'/sign-ckb-raw-tx');
          const request=decodeSearch(url.searchParams.get('_data_'));
          assert.equal(request.signerAddress,address.toString());
          assert.deepEqual(request.witnessIndexes,indices);
          const actual=ccc.Transaction.from(request.tx);
          assert.equal(actual.hash(),transaction.hash());
          for(const [i,witness] of transaction.witnesses.entries()){
            if(i!==indices[0])assert.equal(actual.witnesses[i],witness);
          }
          const signed=await reply(actual,indices[0]);
          onMessage({origin,data:{type:DappRequestType.SignCkbRawTx,data:{tx:JSON.parse(signed.stringify())}}});
        }catch(error){
          popupError=error;
          onMessage({origin,data:{type:DappRequestType.SignCkbRawTx,error:error.message}});
        }
      });
    },
  };
  globalThis.location={href:'http://127.0.0.1:1/'};
  globalThis.window={
    open(){return popup;},matchMedia(){return {matches:false};},navigator:{standalone:false},
    addEventListener(event,listener){assert.equal(event,'message');onMessage=listener;},
    removeEventListener(event){assert.equal(event,'message');},
  };
  try {
    return await signReviewedJoyIdTransaction(signer,transaction,owner,indices[0],check);
  }catch(error){
    throw popupError??error;
  }finally{
    delete globalThis.window;
    delete globalThis.location;
  }
}
