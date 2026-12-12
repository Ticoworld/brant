import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {ccc} from '@ckb-ccc/core';

// The retained-market runner supplies a genuine isolated node and disposable
// wallets. Each buyer gets its own browser context and storage.
export async function runBatchBrowser({app,browser,genesis,market,locks,out,rpc,bundle,connectBrowserWallet}){
  assert.notEqual(genesis,'0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606');
  assert.equal(await rpc('get_block_hash',['0x0']),genesis);
  const roles=(process.env.BRANT_BATCH_WALLET_ROLES||'1,2').split(',').map(Number);
  assert(roles.length>=2&&roles.length<=16&&new Set(roles).size===roles.length);
  const pages=[],http=[],browserErrors=[],timings={participants:roles.length,displayMs:[],approvalMs:[]};
  const evidence=()=>writeFileSync(join(out,'tp03-batch-browser.json'),JSON.stringify({timings,http,browserErrors},null,2));
  const marketPath='/market/'+market.market;
  // Warm the verified market and batch API before attaching browser wallets.
  await app.request('/api/markets/'+market.market);
  await app.request('/api/v2/batch');
  const button=(page,name)=>page.getByRole('button',{name,exact:true});
  let historyFaults=0;
  async function ensureWallet(page,role){
    await page.bringToFront();
    await page.waitForFunction(()=>!document.hidden);
    if(!await page.locator('.brant-wallet[title^=ckt]').count())await connectBrowserWallet(page,bundle,role);
    await page.getByRole('heading',{name:'Batch buy',exact:true}).waitFor();
  }
  try{
    for(const role of roles){
      const page=await browser.newPage();
      pages.push(page);
      page.on('pageerror',error=>browserErrors.push({role,message:error.message}));
      page.on('console',message=>{
        if(message.type()==='error'&&/hydration|Minified React error #418/i.test(message.text())){
          browserErrors.push({role,message:message.text()});
        }
      });
      page.setDefaultTimeout(90000);
      page.setDefaultNavigationTimeout(240000);
      // Next's development reload tears down the injected fixture connection
      // when another context first compiles a route.
      await page.routeWebSocket(/webpack-hmr/,()=>{});
      if(pages.length===1&&process.env.BRANT_BATCH_HISTORY_FAULT==='1'){
        await page.route('**/api/markets/*?committed=*',async route=>{
          historyFaults++;
          await route.fulfill({status:503,json:{error:'Verified market recovery unavailable'}});
        },{times:1});
      }
      await page.route('**/fixture-wallet-rpc',async route=>{
        const {id,method,params}=route.request().postDataJSON();
        try{
          assert(!['send_transaction','generate_block'].includes(method),'A batch participant may only sign');
          await route.fulfill({json:{jsonrpc:'2.0',id,result:await rpc(method,params)}});
        }catch(error){
          await route.fulfill({json:{jsonrpc:'2.0',id,error:{code:-32603,message:String(error)}}});
        }
      });
      page.on('response',response=>{
        if(/\/api\/v2\/(batch|pudge-proof)(?:\?|$)/.test(response.url())){
          http.push({endpoint:new URL(response.url()).pathname,status:response.status()});
        }
      });
      const start=performance.now();
      await page.goto(app.base+marketPath,{waitUntil:'commit'});
      await page.getByRole('heading',{name:market.metadata.ticker+' / CKB',exact:true}).waitFor({timeout:180000});
      timings.displayMs.push(performance.now()-start);
      await connectBrowserWallet(page,bundle,role);
      await page.getByRole('heading',{name:'Batch buy',exact:true}).waitFor();
    }
    const host=pages[0];
    await ensureWallet(host,roles[0]);
    await host.getByLabel('Maximum purchase price in CKB').fill('500');
    await button(host,'Create batch').click();
    const invite=await host.getByLabel('Batch invite code').textContent();
    for(const [index,page] of pages.slice(1).entries()){
      await ensureWallet(page,roles[index+1]);
      await page.getByLabel('Maximum purchase price in CKB').fill('500');
      await page.getByLabel('Batch code').fill(invite);
      await button(page,'Join batch').click();
      await page.getByLabel('Batch invite code').waitFor();
    }
    await ensureWallet(host,roles[0]);
    const quoteStart=performance.now();
    await button(host,'Prepare batch review').click();
    await Promise.all(pages.map(page=>button(page,'Approve batch').waitFor()));
    timings.executableReviewMs=performance.now()-quoteStart;
    const firstApprovalStart=performance.now();
    await button(host,'Approve batch').click();
    await host.getByText('Your approval is recorded. Waiting for the other wallets.',{exact:true}).waitFor();
    assert(await button(host,'Submit batch').isDisabled());
    timings.approvalMs.push(performance.now()-firstApprovalStart);
    if(process.env.BRANT_BATCH_RESTART==='1'){
      if(app.restart)timings.backendRestart=await app.restart();
      for(const [index,page] of pages.entries()){
        await page.goto('about:blank');
        await page.goto(app.base+marketPath,{waitUntil:'commit'});
        await ensureWallet(page,roles[index]);
      }
      await host.getByText('Your approval is recorded. Waiting for the other wallets.',{exact:true}).waitFor();
      timings.recoveredApprovalAfterReload=true;
    }
    for(const [index,page] of pages.slice(1).entries()){
      await ensureWallet(page,roles[index+1]);
      const start=performance.now();
      await button(page,'Approve batch').click();
      await button(page,'Approve batch').waitFor({state:'hidden'});
      assert.equal(await page.evaluate(()=>window.atomicApprovals),1);
      timings.approvalMs.push(performance.now()-start);
    }
    const submitted=host.waitForResponse(r=>r.url().endsWith('/api/v2/batch')&&r.request().postDataJSON()?.action==='submit');
    const start=performance.now();
    await button(host,'Submit batch').click();
    const submission=await submitted;
    assert.equal(submission.status(),200,await submission.text());
    timings.submissionMs=performance.now()-start;
    const hash=await host.getByLabel('Batch transaction hash').textContent();
    const settlementStart=performance.now();
    let receipt;
    for(let i=0;i<30;i++){
      await rpc('generate_block');
      receipt=await rpc('get_transaction',[hash]);
      if(receipt.tx_status.status==='committed')break;
      await delay(300);
    }
    assert.equal(receipt.tx_status.status,'committed');
    timings.settlementMs=performance.now()-settlementStart;
    assert.equal(await rpc('get_block_hash',[receipt.tx_status.block_number]),receipt.tx_status.block_hash);
    const block=await rpc('get_block_by_number',[receipt.tx_status.block_number]);
    const tx=block.transactions.find(row=>row.hash===hash);
    assert(tx);
    const confirmationStart=performance.now();
    await Promise.all(pages.map(page=>page.getByText('Batch confirmed',{exact:true}).waitFor()));
    timings.confirmationMs=performance.now()-confirmationStart;
    timings.hash=hash;
    timings.block=receipt.tx_status.block_hash;
    if(process.env.BRANT_BATCH_HISTORY_FAULT==='1'){
      await host.waitForResponse(async response=>{
        if(!response.url().includes('?committed='+hash)||response.status()!==200)return false;
        const body=await response.json().catch(()=>null);
        return body?.incorporatedTrade===hash&&body.history.filter(fill=>fill.hash===hash).length===roles.length;
      });
      assert.equal(historyFaults,1);
      timings.browserHistoryRecoveredAfter503=true;
    }
    let result;
    for(let attempt=0;attempt<5;attempt++){
      try{
        result=await app.request('/api/markets/'+market.market+'?committed='+hash);
        break;
      }catch(error){
        if(!String(error).includes(' 503 ')||attempt===4)throw error;
        timings.historyRetries=(timings.historyRetries||0)+1;
        await delay(1000);
      }
    }
    const fills=result.history.filter(row=>row.hash===hash);
    const owners=roles.map(role=>ccc.Script.from(locks[role]).hash());
    assert.deepEqual(fills.map(fill=>fill.owner).sort(),[...owners].sort());
    const before=await Promise.all(tx.inputs.map(async ({previous_output:point})=>
      (await rpc('get_transaction',[point.tx_hash])).transaction.outputs[Number(point.index)]));
    const capacity=cells=>cells.reduce((sum,cell)=>sum+BigInt(cell.capacity),0n);
    assert.equal(capacity(before)-capacity(tx.outputs),1_000_000n);
    for(const fill of fills){
      assert.equal(fill.quantity,'1');
      const index=fill.executionIndex+4;
      const buyer=script=>ccc.Script.from({codeHash:script.code_hash,hashType:script.hash_type,args:script.args}).hash();
      assert.equal(buyer(before[index].lock),fill.owner);
      assert.equal(buyer(tx.outputs[index].lock),fill.owner);
      const fee=1_000_000n/BigInt(roles.length)+(BigInt(fill.executionIndex)<1_000_000n%BigInt(roles.length)?1n:0n);
      assert.equal(BigInt(before[index].capacity)-BigInt(tx.outputs[index].capacity),BigInt(fill.amountShannons)+fee);
    }
    timings.fills=fills;
    assert.deepEqual(browserErrors,[],'Unexpected browser errors during batch settlement');
  }catch(error){
    await Promise.all(pages.map((page,index)=>page.screenshot({path:join(out,`tp03-batch-error-${index}.png`)}).catch(()=>{})));
    throw error;
  }finally{
    evidence();
    await Promise.all(pages.map(page=>page.close()));
  }
}
