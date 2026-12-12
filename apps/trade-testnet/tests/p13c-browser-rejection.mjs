import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {ccc} from '@ckb-ccc/core';
import {createRequire} from 'node:module';
import {setTimeout as delay} from 'node:timers/promises';

const market='0x7c612b86b837d5edcd7dbbcf5873103cc4cdc992149b8a60a5861f67fac400a9';
const reviewRpc=async(method,params)=>{
  const response=await fetch('http://127.0.0.1:19234/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:1,jsonrpc:'2.0',method,params})});
  return (await response.json()).result;
};
const withdrawal=await reviewRpc('get_transaction',['0x1202b2ebc4604fee9c5bac91e6e7e722d2976bd38e90c5579171777030b44c9d']);
assert.equal(withdrawal.tx_status.status,'committed');
const output=withdrawal.transaction.outputs[3].lock;
const require=createRequire(import.meta.url);
const settle=process.argv.includes('--settle');
const wallet=settle?createRequire(require.resolve('@ckb-ccc/core'))('ethers').Wallet.createRandom():undefined;
const owner=ccc.Script.from({codeHash:output.code_hash,hashType:output.hash_type,
  args:wallet?`0x12${wallet.address.slice(2).toLowerCase()}00`:output.args});
const evm='0x'+owner.args.slice(4,-2);
if(wallet){
  console.log('Fund the isolated fixture lock args',owner.args);
  const deadline=Date.now()+300_000;
  for(;;){
    const lock={code_hash:owner.codeHash,hash_type:owner.hashType,args:owner.args};
    const cells=await reviewRpc('get_cells',[{script:lock,script_search_mode:'exact',script_type:'lock'},'desc','0x1']).catch(()=>null);
    if(cells?.objects.length)break;
    assert(Date.now()<deadline,'Fixture funding timed out');
    await delay(1000);
  }
}
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
  const context=await browser.newContext({serviceWorkers:'block'});
  const submissions=[];
  await context.route('**/*',async route=>{
    if(route.request().postData()?.includes('"send_transaction"')){
      const call=route.request().postDataJSON();
      assert(wallet&&!Array.isArray(call)&&route.request().url()==='http://127.0.0.1:19234/','Unexpected transaction submission');
      assert.equal(await reviewRpc('get_block_hash',['0x0']),'0xe2924e67146db15d48fd7107f6a3d11d87daefac442251abe5a615a191467b6c');
      const response=await route.fetch();
      const row=await response.json();
      assert.match(row.result,/^0x[0-9a-f]{64}$/);
      submissions.push(row.result);
      await route.fulfill({response});
      for(let index=0;index<4;index++)await reviewRpc('generate_block',[]);
    }
    else await route.continue();
  });
  if(wallet)await context.exposeBinding('signFixtureMessage',(_source,hex)=>wallet.signMessage(ccc.bytesFrom(hex)));
  await context.addInitScript(account=>{
    let enabled=false;
    const provider={
      isMetaMask:true,
      on(){},removeListener(){},
      async request({method,params}){
        (window.walletCalls??=[]).push(method);
        if(method==='eth_requestAccounts'){enabled=true;return [account];}
        if(method==='eth_accounts')return enabled?[account]:[];
        if(method==='eth_chainId')return '0x1';
        if(method==='personal_sign'){
          window.requestedSignature=params;
          if(window.allowFixtureSignature)return window.signFixtureMessage(params[0]);
          throw Object.assign(new Error('User rejected'),{code:4001});
        }
        throw Error('Unexpected wallet method');
      },
    };
    window.addEventListener('eip6963:requestProvider',()=>window.dispatchEvent(new CustomEvent('eip6963:announceProvider',{detail:{
      info:{uuid:'47ee0475-2c46-4da8-a530-41680d4d8840',name:'MetaMask',rdns:'io.metamask',icon:'data:image/png;base64,'},provider,
    }})));
  },evm);
  const page=await context.newPage();
  page.on('pageerror',error=>console.log(error.message));
  page.on('dialog',async dialog=>{assert.match(dialog.message(),/Isolated MetaMask OmniLock/);await dialog.accept();});
  await page.goto('http://127.0.0.1:3152/market/'+market,{timeout:120_000,waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Connect Wallet',exact:true}).first().click({timeout:60_000});
  await page.getByText('MetaMask',{exact:true}).first().click({timeout:30_000});
  const evmOption=page.getByRole('button',{name:/EVM/i}).first();
  await evmOption.click({timeout:15_000}).catch(()=>{});
  await page.getByTitle(ccc.Address.from({script:owner,prefix:'ckt'}).toString(),{exact:true}).first().waitFor({timeout:20_000}).catch(async error=>{
    console.log(await page.locator('ccc-connector').ariaSnapshot(),await page.getByRole('status').allTextContents(),await page.evaluate(()=>window.walletCalls));
    console.log((await page.locator('header').first().innerText()).slice(0,500));
    throw error;
  });
  await page.getByLabel(/You pay/).fill('25');
  await page.locator('.preview-action').filter({hasText:/^Buy$/}).click({timeout:45_000});
  await page.waitForFunction(()=>Boolean(window.requestedSignature),{},{timeout:45_000});
  assert.equal(submissions.length,0);
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(key=>/^roveko-pudge-trade-v1:/.test(key))),false);
  console.log('MetaMask-shaped provider connected to the isolated address and rejected a reviewed Buy without submission');
  if(wallet){
    await page.evaluate(()=>{window.allowFixtureSignature=true;});
    for(const side of ['buy','sell','buy']){
      await page.getByRole('button',{name:side==='buy'?'Buy':'Sell',exact:true}).first().click();
      if(side==='buy')await page.getByLabel(/You pay/).fill('25');
      else await page.getByLabel(/You sell/).fill('1');
      const count=submissions.length;
      await page.locator('.preview-action').filter({hasText:side==='buy'?/^Buy$/:/^Sell$/}).click({timeout:60_000});
      const deadline=Date.now()+65_000;
      let receipt;
      while(Date.now()<deadline){
        if(submissions[count])receipt=await reviewRpc('get_transaction',[submissions[count]]);
        if(receipt?.tx_status?.status==='committed')break;
        await delay(500);
      }
      assert.equal(receipt?.tx_status?.status,'committed');
      assert.equal(await reviewRpc('get_block_hash',[receipt.tx_status.block_number]),receipt.tx_status.block_hash);
      console.log('Isolated application',side,submissions[count]);
    }
    console.log('Retained fixture owner lock hash',owner.hash());
  }
}finally{await browser.close();}
