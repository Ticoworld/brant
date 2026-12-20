import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ccc} from '@ckb-ccc/core';

export async function compareBrowserExecution({app,browser,genesis,market,locks,out,rpc,bundle,connectBrowserWallet}){
  const marketPath='/market/'+market.market;
  const apiPath='/api/markets/'+market.market;
  const submissions=[], events=[];
  const original=await app.request(apiPath);
  const users=await Promise.all([1,2].map(async role=>{
    const context=await browser.newContext();
    const page=await context.newPage();
    page.setDefaultTimeout(60_000);
    page.on('pageerror',error=>events.push({role,event:'page-error',message:error.message}));
    const owner=ccc.Script.from(locks[role]).hash();
    const key=`roveko-pudge-trade-v1:${genesis}:${owner}:${market.market}`;
    await page.route('**/fixture-wallet-rpc',async route=>{
      const {id,method,params}=route.request().postDataJSON();
      try{
        if(method==='send_transaction'){
          const transaction=params[0];
          assert.equal(ccc.Script.from({codeHash:transaction.outputs[4].lock.code_hash,
            hashType:transaction.outputs[4].lock.hash_type,args:transaction.outputs[4].lock.args}).hash(),owner);
          submissions.push({role,at:Date.now()});
        }
        const result=await rpc(method,params);
        if(method==='send_transaction')submissions.findLast(row=>row.role===role).hash=result;
        await route.fulfill({json:{jsonrpc:'2.0',id,result}});
      }catch(error){
        events.push({role,event:method,message:String(error)});
        await route.fulfill({json:{jsonrpc:'2.0',id,error:{code:-32603,message:String(error)}}});
      }
    });
    await page.goto(app.base+marketPath,{waitUntil:'commit',timeout:120_000});
    await connectBrowserWallet(page,bundle,role);
    await page.locator('.brant-wallet[title^=ckt]').waitFor();
    return {role,owner,key,page};
  }));
  const before=await Promise.all(users.map(({owner})=>app.request('/api/v2/pudge-proof',{manifest:original.manifest,owner,side:'balance'})));
  const prepare=async user=>{
    const start=Date.now();
    await user.page.locator('.preview-editable input').fill('25');
    await user.page.waitForFunction(()=>{
      const button=document.querySelector('.preview-action');
      return button?.textContent==='Buy'&&!button.disabled;
    });
    events.push({role:user.role,event:'review-ready',ms:Date.now()-start});
  };
  async function waitForSubmission(offset){
    for(let attempt=0;attempt<120;attempt++){
      if(submissions.slice(offset).some(row=>row.hash))return;
      await delay(250);
    }
    throw Error('No isolated submission was acknowledged');
  }
  async function settle(offset){
    const candidates=submissions.slice(offset).filter(row=>row.hash);
    for(let attempt=0;attempt<14;attempt++){
      await rpc('generate_block');
      const rows=await Promise.all(candidates.map(async candidate=>({
        ...candidate, receipt:await rpc('get_transaction',[candidate.hash]),
      })));
      const fills=rows.filter(row=>row.receipt?.tx_status?.status==='committed');
      if(!fills.length)continue;
      for(const fill of fills){
        const {block_number,block_hash}=fill.receipt.tx_status;
        assert.equal(await rpc('get_block_hash',[block_number]),block_hash);
        const user=users.find(row=>row.role===fill.role);
        await user.page.waitForFunction(({key,hash})=>{
          const saved=localStorage.getItem(key+':settled');
          return saved&&JSON.parse(JSON.parse(saved).raw).txHash===hash;
        },{key:user.key,hash:fill.hash});
        fill.confirmedMs=Date.now()-fill.at;
      }
      return fills;
    }
    throw Error('No isolated submission reached canonical commitment');
  }
  try{
    const directStart=Date.now();
    await Promise.all(users.map(prepare));
    await Promise.all(users.map(({page})=>page.locator('.preview-action').click()));
    await waitForSubmission(0);
    // Leave time for both independently authorized reviews to reach the node.
    await delay(2500);
    const direct=await settle(0);
    assert.equal(direct.length,1);
    const directElapsed=Date.now()-directStart;
    await Promise.all(users.map(({page,role})=>page.screenshot({path:join(out,`tp03-direct-${role}.png`)})));

    // The queue lives in the test driver. It grants a fresh review turn before
    // wallet approval and leaves the real application in charge of settlement.
    const queueStart=Date.now();
    const unsuccessful=users.find(user=>user.role!==direct[0].role);
    const queued=[];
    for(const user of [unsuccessful]){
      const waitingMs=Date.now()-queueStart;
      await user.page.waitForFunction(key=>!localStorage.getItem(key),user.key);
      await user.page.reload({waitUntil:'commit',timeout:120_000});
      await connectBrowserWallet(user.page,bundle,user.role);
      await user.page.locator('.brant-wallet[title^=ckt]').waitFor();
      await prepare(user);
      const offset=submissions.length;
      await user.page.locator('.preview-action').click();
      await waitForSubmission(offset);
      const [fill]=await settle(offset);
      queued.push({...fill,waitingMs});
    }
    const final=await app.request(apiPath);
    assert.equal(BigInt(final.inventory)+BigInt(final.custody),BigInt(final.supply));
    // Close the browsers before the final balance reads so their background
    // refreshes no longer compete for the bounded proof service.
    await Promise.all(users.map(({page})=>page.context().close()));
    const after=[];
    for(const {owner} of users){
      after.push(await app.request('/api/v2/pudge-proof',{manifest:final.manifest,owner,side:'balance'}));
    }
    const fills=[...direct,...queued];
    for(const [index,user] of users.entries()){
      const quantities=final.history.filter(row=>fills.some(fill=>fill.hash===row.hash)&&row.owner===user.owner);
      assert.equal(quantities.length,fills.filter(fill=>fill.role===user.role).length);
      assert.equal(BigInt(after[index].balance)-BigInt(before[index].balance),quantities.reduce((sum,row)=>sum+BigInt(row.quantity),0n));
    }
    const summary={direct:{elapsedMs:directElapsed,fills:direct},queue:{elapsedMs:Date.now()-queueStart,fills:queued},
      history:final.history.filter(row=>fills.some(fill=>fill.hash===row.hash)),submissions,events,
      inventory:final.inventory,custody:final.custody,owners:after.map(row=>({owner:row.owner,balance:row.balance}))};
    writeFileSync(join(out,'tp03-browser-comparison.json'),JSON.stringify(summary,null,2),{flag:'wx'});
  }catch(error){
    writeFileSync(join(out,'tp03-browser-partial.json'),JSON.stringify({error:String(error),submissions,events},null,2),{flag:'wx'});
    throw error;
  }finally{
    await Promise.all(users.map(({page})=>page.context().close()));
  }
}
