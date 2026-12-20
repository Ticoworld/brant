import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright-core';
import {ccc} from '@ckb-ccc/core';
import {launchBudgetTerms} from '../lib/v2-engine/launch-terms.ts';
import {formatTokenAmount} from '../lib/v2-engine/denomination.ts';
import {formatCkb} from '../app/trader/rpc.ts';
import {discoverLaunchFunding} from '../lib/v2-engine/multi-funding.ts';
import {startSharedMarketApp} from './shared-market-app-runner.mjs';
import {compareBrowserExecution} from './tp03-browser-execution.mjs';
export async function runSharedLaunch({rpc,genesis,hashes,deps,secp,locks,out,connectBrowserWallet,resumeMarket,priorTrades,retainedEvidence,wallets,cell,tx,sign,commit,camel}){
 if(process.env.BRANT_WO4_FUNDING_ONLY==='1'){
  assert.notEqual(genesis,'0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606');
  const measure=async(walletCells)=>{const counts={},start=performance.now();const counted=async(method,params)=>{counts[method]=(counts[method]||0)+1;return rpc(method,params);};const selected=await discoverLaunchFunding(counted,ccc.Script.from(locks[2]),145201000000n);assert.equal(selected.length,1);assert.equal(counts.get_live_cell,1);return {walletCells,selectedInputs:selected.length,rpc:counts,ms:performance.now()-start,scope:'real isolated CKB; not public latency'};};
  const small=await measure(1),U=100000000n,fee=1000000n;
  const outputs=Array.from({length:100},()=>cell(61n*U,locks[2]));outputs.push(cell(wallets[2].capacity-6100n*U-fee,locks[2]));
  await commit('wo4-large-wallet-funding-fixture',sign(tx([wallets[2]],outputs),[wallets[2]],[2]));
  const tip=await rpc('get_tip_header');for(let attempt=0;attempt<100;attempt++){if(BigInt((await rpc('get_indexer_tip')).block_number)>=BigInt(tip.number))break;await delay(100);}
  const large=await measure(101);writeFileSync(join(out,'wo4-funding-measurements.json'),JSON.stringify({small,large},null,2));return;
 }
 const fixture={};for(const [name,key]of Object.entries({market:'market_smt',marker:'marker_candidate',custody:'custody_smt',custodyMarker:'custody_marker',ownerLock:'atomic_initializer',xudt:'xudt'}))fixture[name]={...deps[key],dataHash:hashes[key]};
 const secpCell=await rpc('get_live_cell',[{tx_hash:secp.outPoint.txHash,index:secp.outPoint.index},true]);fixture.secp={...secp,dataHash:ccc.hashCkb(secpCell.cell.data.content)};
 const appRoot=fileURLToPath(new URL('..',import.meta.url)),require=createRequire(import.meta.url),webpack=require('next/dist/compiled/webpack/webpack').webpack;
 const entry=join(out,'atomic-wallet-entry.cjs');writeFileSync(entry,`require(${JSON.stringify(join(appRoot,'tests/v2-browser-wallet-entry.cjs'))});const create=window.createDisposableTestSigner;window.createDisposableTestSigner=(...args)=>{const s=create(...args),sign=s.signOnlyTransaction.bind(s);s.signOnlyTransaction=(...v)=>{if(window.rejectAtomicOnce){window.rejectAtomicOnce=false;throw Error('Fixture wallet rejection');}window.atomicSignerEntered=performance.now();window.atomicApprovals=(window.atomicApprovals||0)+1;return sign(...v)};s.signMessageRaw=()=>{throw Error('Atomic launch must not request metadata approval')};return s;};`);
 await new Promise((ok,no)=>webpack({mode:'development',target:'web',entry,output:{path:out,filename:'atomic-wallet.js'}},(e,stats)=>e||stats.hasErrors()?no(e||Error(stats.toString({all:false,errors:true}))):ok()));
 const app=await startSharedMarketApp({genesis,fixture,out,dbPath:join(out,'atomic-browser.sqlite'),approvedCreator:ccc.Script.from(locks[2]).hash(),startupTimeoutMs:600_000});
 let pauseMining=false;let mining=!resumeMarket;const mine=(async()=>{while(mining){await delay(500);if(mining&&!pauseMining)await rpc('generate_block');}})();
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_BIN||'/home/timot/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome',args:['--no-sandbox']});
 let page,launchedMarket,consolidation;const errors=[],requests=[],trades=priorTrades?[...priorTrades]:[],quoteDiagnostics=[];
 try{
  page=await browser.newPage();page.setDefaultTimeout(120000);page.setDefaultNavigationTimeout(360000);
  page.on('console',m=>{if(m.text().includes('Brant quote')){quoteDiagnostics.push(m.text());writeFileSync(join(out,'quote-diagnostics.json'),JSON.stringify(quoteDiagnostics,null,2));}});
  page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.url().includes('/api/v2/launch/'))requests.push({url:r.url(),status:r.status(),serverTiming:r.headers()['server-timing']});});
  await page.route('**/fixture-wallet-rpc',async route=>{const p=route.request().postDataJSON();try{let funding=false;if(p.method==='send_transaction'){assert(launchedMarket,'Unexpected wallet broadcast during Launch');const signed=ccc.Transaction.from((await import('@ckb-ccc/core/advanced')).cccA.JsonRpcTransformers.transactionTo(p.params[0]));funding=signed.outputs.length===1&&signed.outputs[0].lock.hash()===ccc.Script.from(locks[2]).hash();assert(funding||signed.outputs[0].lock.hash()===launchedMarket);await rpc('estimate_cycles',[p.params[0]]);}
 const result=await rpc(p.method,p.params);
 if(p.method==='send_transaction'){let committed=false;for(let i=0;i<30;i++){await rpc('generate_block');const receipt=await rpc('get_transaction',[result]);if(receipt.tx_status.status==='committed'){assert.equal(await rpc('get_block_hash',[receipt.tx_status.block_number]),receipt.tx_status.block_hash);for(let j=0;j<100;j++){const indexed=await rpc('get_indexer_tip');if(BigInt(indexed.block_number)>=BigInt(receipt.tx_status.block_number))break;await delay(100);}if(funding)consolidation={hash:result,receipt};else trades.push({hash:result,receipt});committed=true;break;}await delay(500);}assert(committed,'Transaction did not commit');if(funding&&process.env.BRANT_TP02_FRAGMENT==='1'){await route.abort('failed');return;}} await route.fulfill({json:{jsonrpc:'2.0',id:p.id,result}});}catch(e){await route.fulfill({json:{jsonrpc:'2.0',id:p.id,error:{code:-32603,message:String(e)}}});}});
  let market,catalog;
  if(!resumeMarket){
  await app.request('/api/v2/launch/sessions',{owner:ccc.Script.from(locks[2]).hash()});
  await page.goto(app.base+'/launch',{waitUntil:'commit'});await connectBrowserWallet(page,join(out,'atomic-wallet.js'));
  await page.locator('.brant-wallet[title^=ckt]').waitFor();
  await page.getByLabel('Token name',{exact:true}).fill('Atomic Browser');await page.getByLabel('Ticker',{exact:true}).fill('ABR');
  await page.getByLabel(/Initial purchase \(CKB\)/).fill('91');
  await page.getByRole('button',{name:'Review launch',exact:true}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Launch token')||document.querySelector('p[role=alert]'));if(await page.locator('p[role=alert]').count())throw Error(await page.locator('p[role=alert]').innerText());
  await page.getByRole('button',{name:'Back',exact:true}).click();
  await page.getByLabel(/Initial purchase \(CKB\)/).fill('92');
  await page.getByRole('button',{name:'Review launch',exact:true}).click();
  const launch=page.getByRole('button',{name:'Launch token',exact:true});await launch.waitFor();await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Launch token'&&!b.disabled));
  await page.route('**/api/v2/launch/submit',async route=>{await route.fetch();await route.abort('failed');},{times:1});
  await page.evaluate(()=>{window.atomicClick=performance.now();});await launch.click();await page.getByText('Submission is awaiting confirmation.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.atomicApprovals),1);
  writeFileSync(join(out,'wo4-signer-timing.json'),JSON.stringify(await page.evaluate(()=>({clickToFixtureSignerMs:window.atomicSignerEntered-window.atomicClick,kind:'isolated disposable signer; not public latency'})),null,2));
  const pendingMarket=await page.evaluate(()=>Object.entries(localStorage).find(([key])=>key.startsWith('brant-launch-session:'))?.[1]);assert(pendingMarket);
  await app.restart();await app.request('/api/v2/launch/sessions',{owner:ccc.Script.from(locks[2]).hash()});await page.reload({waitUntil:'commit'});await connectBrowserWallet(page,join(out,'atomic-wallet.js'));
  await page.getByLabel('Token name',{exact:true}).waitFor();assert.equal(await page.getByLabel('Token name',{exact:true}).inputValue(),'');
  await page.route('**/api/v2/launch/reconcile',route=>route.fulfill({status:503,json:{error:'Injected temporary publication outage'}}),{times:1});
  await page.getByLabel('Saved launches').selectOption(pendingMarket);
  await page.getByText('Token launched and metadata published',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.atomicApprovals||0),0);
  catalog=await app.request('/api/markets/catalog');market=catalog.markets.find(m=>m.metadata.ticker==='ABR');assert(market,'Atomic publication missing from catalog');launchedMarket=market.market;
  await page.screenshot({path:join(out,'atomic-browser-launched.png'),fullPage:true});
  await page.getByRole('link',{name:'Open market',exact:true}).waitFor();
  if(process.env.BRANT_TP03_BROWSER==='1'){
   mining=false;await mine;
   await compareBrowserExecution({app,browser,genesis,market,locks,out,rpc,secp,bundle:join(out,'atomic-wallet.js'),connectBrowserWallet});
   return;
  }
  await page.getByRole('button',{name:'切换到简体中文',exact:true}).click();
  await page.getByRole('button',{name:'创建新代币',exact:true}).waitFor();
  await page.getByRole('button',{name:'Switch to English',exact:true}).click();
  await page.getByRole('button',{name:'Create new token',exact:true}).click();
  assert.equal(await page.getByLabel('Token name',{exact:true}).inputValue(),'');
  assert.equal(await page.getByLabel('Ticker',{exact:true}).inputValue(),'');
  await page.getByLabel('Token name',{exact:true}).fill('Second Atomic');await page.getByLabel('Ticker',{exact:true}).fill('TWO');
  await page.getByLabel(/Initial purchase \(CKB\)/).fill('91');
  await page.getByRole('button',{name:'Review launch',exact:true}).click();
  await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent==='Launch token'&&!b.disabled));
  await page.evaluate(()=>{window.rejectAtomicOnce=true;});
  await page.getByRole('button',{name:'Launch token',exact:true}).click();
  await page.getByText('Wallet approval did not finish. You can try again.',{exact:true}).waitFor();
  pauseMining=true;
  await page.route('**/api/v2/launch/submit',async route=>{await route.fetch();await route.abort('failed');},{times:1});
  await launch.click();
  await page.getByText('Submission is awaiting confirmation.',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.atomicApprovals),1);
  const secondPending=await page.evaluate(()=>Object.entries(localStorage).find(([key])=>key.startsWith('brant-launch-session:'))?.[1]);assert(secondPending);
  await app.restart();await app.request('/api/v2/launch/sessions',{owner:ccc.Script.from(locks[2]).hash()});
  await page.reload({waitUntil:'commit'});await connectBrowserWallet(page,join(out,'atomic-wallet.js'));
  await page.getByLabel('Saved launches').waitFor();assert.equal(await page.getByLabel('Token name',{exact:true}).inputValue(),'');
  assert(await page.getByLabel('Saved launches').locator('option').count()>=3);
  await page.getByLabel('Saved launches').selectOption(secondPending);pauseMining=false;
  await page.getByText('Token launched and metadata published',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.atomicApprovals||0),0);
  const repeated=await app.request('/api/markets/catalog');assert(repeated.markets.some(m=>m.metadata.ticker==='TWO'));
  await page.getByRole('button',{name:'Create new token',exact:true}).click();
  await page.getByLabel('Saved launches').selectOption(market.market);
  await page.getByText('Token launched and metadata published',{exact:true}).waitFor();
  }else{catalog=await app.request('/api/markets/catalog');market=catalog.markets.find(m=>m.market===resumeMarket);assert(market,'Retained atomic market missing');launchedMarket=market.market;}
  if(process.env.BRANT_BATCH_TRADING==='1'&&resumeMarket){
   const {runBatchBrowser}=await import('./tp03-batch-browser.mjs');
   await runBatchBrowser({app,browser,genesis,market,locks,out,rpc,bundle:join(out,'atomic-wallet.js'),connectBrowserWallet});
   return;
  }
  if(process.env.BRANT_TP03_BROWSER==='1'&&resumeMarket){
   await compareBrowserExecution({app,browser,genesis,market,locks,out,rpc,bundle:join(out,'atomic-wallet.js'),connectBrowserWallet});
   return;
  }
  if(process.argv.includes('--creator-lifecycle')){
   const data=await app.request('/api/markets/'+market.market);
   assert.equal(data.supply,resumeMarket?'2000':'1000000');
   return;
  }
  // Stop empty-block mining before stable-snapshot funding selection. Trades
  // mine on submission, matching the existing wallet acceptance harness.
  mining=false;await mine;
  const data=await app.request('/api/markets/'+market.market);assert.equal(data.supply,resumeMarket?'2000':'1000000');
  const proof=await app.request('/api/v2/pudge-proof',{manifest:data.manifest,owner:market.owner,side:'balance'});assert.equal(proof.balance,resumeMarket?'7':String(launchBudgetTerms('92').quantity));assert.equal(data.token.decimals??0,resumeMarket?0:2);assert.equal(proof.root,data.custodyRoot);
  if(process.env.BRANT_TP02_FRAGMENT==='1'){
   const lock=locks[2],pageCells=await rpc('get_cells',[{script:{code_hash:lock.codeHash,hash_type:lock.hashType,args:lock.args},script_type:'lock',script_search_mode:'exact',with_data:true},'desc','0x64']);
   const plain=pageCells.objects.filter(c=>!c.output.type&&c.output_data==='0x').sort((a,b)=>BigInt(a.output.capacity)>BigInt(b.output.capacity)?-1:1)[0];assert(plain);
   const input={...camel(plain.output),capacity:BigInt(plain.output.capacity),data:'0x',outPoint:{txHash:plain.out_point.tx_hash,index:plain.out_point.index}};
   const fee=1_000_000n,part=100n*100_000_000n;assert(input.capacity>3n*part+fee+61n*100_000_000n);
   await commit('tp02-fragment',sign(tx([input],[cell(part,lock),cell(part,lock),cell(part,lock),cell(input.capacity-fee-3n*part,locks[1])]),[input],[2]));
   const tip=await rpc('get_tip_header');for(let i=0;i<100;i++){if(BigInt((await rpc('get_indexer_tip')).block_number)>=BigInt(tip.number))break;await delay(100);}
  }
  await page.goto(app.base+'/market/'+market.market,{waitUntil:'commit'});await connectBrowserWallet(page,join(out,'atomic-wallet.js'));
  await page.locator('.brant-wallet[title^=ckt]').waitFor();
  if(process.env.BRANT_TP02_FRAGMENT==='1'){
   await page.locator('.preview-editable input').fill('80');
   await page.getByText('Funding is split across Cells; this trade needs one larger funding Cell.').waitFor();
   await page.getByRole('button',{name:'Review funding preparation'}).click();
   await page.getByText('Combined capacity',{exact:true}).waitFor();
   await page.getByRole('region',{name:'Trade'}).getByText('300 CKB',{exact:true}).waitFor();
   const approvals=await page.evaluate(()=>window.atomicApprovals||0);
   await page.evaluate(()=>{window.rejectAtomicOnce=true;});await page.getByRole('button',{name:'Approve funding preparation'}).click();
   await page.getByText('Wallet approval was cancelled. Review the funding transaction and try again.').waitFor();assert(!consolidation);
   await page.getByRole('button',{name:'Approve funding preparation'}).click();
   await page.getByText('Funding confirmed. Refreshing wallet balance.').waitFor({timeout:120000});assert(consolidation);
   assert.equal(await page.evaluate(()=>window.atomicApprovals||0),approvals+1);
   const max=page.getByRole('button',{name:'Max',exact:true});await max.waitFor();await page.waitForFunction(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent==='Max');return b&&!b.disabled;});await max.click();assert.notEqual(await page.locator('.preview-editable input').inputValue(),'');
   const output=BigInt(consolidation.receipt.transaction.outputs[0].capacity);
   const actual=await page.locator('.preview-editable input').inputValue();
   const [whole,fraction='']=actual.split('.');assert.equal(BigInt(whole)*100_000_000n+BigInt(fraction.padEnd(8,'0')),output-61n*100_000_000n);
  }
  let unavailableResponses=0;
  await page.route(url=>url.pathname==='/api/markets/'+market.market&&url.searchParams.has('committed'),async route=>{
    unavailableResponses++;
    await route.fulfill({status:503,json:{error:'Fixture incorporation unavailable'}});
  },{times:3});
  const expectedSides=['buy','buy','sell','buy','sell'];
  for(const side of priorTrades?[]:expectedSides){
    const started=Date.now();
    await page.locator('.preview-segment').getByRole('button',{name:side==='buy'?'Buy':'Sell',exact:true}).click();
    await page.locator('.preview-editable input').fill(side==='buy'?'20':resumeMarket?'1':'1.25');
    const label=side==='buy'?'Buy':'Sell';
    await page.waitForFunction(label=>{const b=document.querySelector('.preview-action');return b?.textContent===label&&!b.disabled;},label,{timeout:120000});
    const ready=Date.now(),priorCount=trades.length;
    const incorporation=page.waitForResponse(response=>{
      const url=new URL(response.url());
      return response.ok()&&url.pathname==='/api/markets/'+market.market&&url.searchParams.has('committed');
    },{timeout:55000}).catch(()=>null);
    await page.locator('.preview-action').click();
    const key=`roveko-pudge-trade-v1:${genesis}:${market.owner}:${market.market}:settled`;
    while(trades.length===priorCount&&Date.now()-ready<120000)await delay(100);
    assert.equal(trades.length,priorCount+1);
    const trade=trades.at(-1);
    await page.waitForFunction(({key,hash})=>{const raw=localStorage.getItem(key);return raw&&JSON.parse(JSON.parse(raw).raw).txHash===hash;},{key,hash:trade.hash},{timeout:120000});
    trade.timings={preparationMs:ready-started,clickToSettledMs:Date.now()-ready};
    if(priorCount===0){
      await page.waitForFunction(()=>document.querySelector('.preview-action')?.disabled===true);
    }
    const incorporated=await incorporation;
    assert(incorporated,'Expected coherent incorporation after '+trade.hash);
    assert.equal(new URL(incorporated.url()).searchParams.get('committed'),trade.hash);
    const combined=await incorporated.json();
    assert.equal(combined.incorporatedTrade,trade.hash);
    assert(combined.history.some(event=>event.hash===trade.hash));
    assert.equal(BigInt(combined.inventory)+BigInt(combined.custody),BigInt(data.supply));
    const execution=combined.history.find(event=>event.hash===trade.hash);
    assert.equal(execution.side,side);
    if(side==='buy')assert(BigInt(execution.amountShannons)+1_000_000n<=2_000_000_000n);
    else assert.equal(BigInt(execution.quantity),resumeMarket?1n:125n);
    const [points,custodyVersion]=JSON.parse(combined.executionVersion);
    assert.deepEqual(points,combined.executionPoints);
    assert.deepEqual(points,Array.from({length:4},(_,index)=>({tx_hash:trade.hash,index:'0x'+index.toString(16)})));
    assert.equal(custodyVersion,[combined.identity,trade.hash,'0x2',combined.custodyRoot.slice(2)].join(':'));
    if(process.env.BRANT_TP02_FRAGMENT==='1'){
      const walletCapacity=BigInt(trade.receipt.transaction.outputs[4].capacity);
      const expectedBudget=formatCkb(walletCapacity-61n*100_000_000n)+' CKB';
      await page.locator('.preview-ticket-details p').filter({hasText:'Maximum single-Cell budget'}).getByText(expectedBudget,{exact:true}).waitFor({timeout:120000});
    }

  }
  if(!priorTrades)assert.equal(unavailableResponses,3);
  assert.equal(trades.length,priorTrades?2:expectedSides.length);
  assert.equal(new Set(trades.map(trade=>trade.hash)).size,trades.length);
  for(const trade of trades){const current=await rpc('get_transaction',[trade.hash]);assert.equal(current.tx_status.status,'committed');assert.equal(current.tx_status.block_hash,trade.receipt.tx_status.block_hash);assert.equal(await rpc('get_block_hash',[current.tx_status.block_number]),current.tx_status.block_hash);}
  for(const path of ['/portfolio','/activity']){
    await page.goto(app.base+path,{waitUntil:'commit'});await connectBrowserWallet(page,join(out,'atomic-wallet.js'));
    await page.getByLabel(path==='/portfolio'?'Portfolio market':'Activity market').selectOption(market.market);
    if(path==='/portfolio'){const latest=await app.request('/api/v2/pudge-proof',{manifest:data.manifest,owner:market.owner,side:'balance'});await page.waitForFunction(expected=>document.querySelector('.portfolio-rvk-total dd span')?.textContent===expected,formatTokenAmount(BigInt(latest.balance),data.token.decimals??0),{timeout:120000});}
    else await page.locator(`a[href$="${trades[1].hash}"]`).waitFor({state:'attached'});
    await page.screenshot({path:join(out,'atomic-'+path.slice(1)+'.png'),fullPage:true});
  }
  await app.restart();await app.request('/api/v2/launch/sessions',{owner:ccc.Script.from(locks[2]).hash()});await page.goto(app.base+'/launch',{waitUntil:'commit'});await connectBrowserWallet(page,join(out,'atomic-wallet.js'));
  await page.getByLabel('Saved launches').selectOption(resumeMarket??market.market);
  await page.getByText('Token launched and metadata published',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.atomicApprovals||0),0);
  await app.restart({BRANT_LAUNCH_WRITES:'0'});
  const readOnlyCatalog=await app.request('/api/markets/catalog');assert(readOnlyCatalog.markets.some(m=>m.market===market.market));
  assert.equal(readOnlyCatalog.markets.find(m=>m.market===market.market).metadata.decimals??0,resumeMarket?0:2);
  const recovered=await app.request('/api/markets/'+market.market);assert.equal(recovered.token.decimals??0,resumeMarket?0:2);
  await app.browserAcceptance([market]);
  assert.deepEqual(errors,[]);writeFileSync(join(out,'atomic-browser-acceptance.json'),JSON.stringify({acceptanceVersion:4,creatorLifecycle:resumeMarket?'retained recovery only':{unsignedCancellation:true,editAndReprepare:true,repeatLaunch:true,mixedCompletedPendingReload:true,walletRejectionRetry:true,publicationFailureRetry:true,bilingual:true,creationDisabledRead:true},resumedMarket:resumeMarket,retainedTrades:Boolean(priorTrades),retainedEvidence,quoteDiagnostics,trades,consolidation,portfolio:true,activity:true,wallet:'SIMULATED disposable fixture',chain:'REAL isolated',oneApproval:resumeMarket?'verified in retained Launch checkpoint':true,noMetadataApproval:true,interruptedSubmissionRecovery:true,proofBalanceVerified:true,market,catalog,requests,timings:app.timings,processes:app.processes,restart:true,errors},null,2));
 }catch(e){if(page)await page.screenshot({path:join(out,'atomic-browser-failure.png'),fullPage:true}).catch(()=>{});writeFileSync(join(out,'atomic-browser-failure.json'),JSON.stringify({error:String(e),errors,requests,quoteDiagnostics,trades},null,2));throw e;}
 finally{await browser.close();mining=false;await mine;await app.stop();}
}
