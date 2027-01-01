import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = process.argv[2];
if (!base) throw Error("Pass the Phase 2 preview origin");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const results=[];
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.setDefaultTimeout(45_000);
    const errors=[], api=[];
    page.on("pageerror", error=>errors.push(error.message));
    page.on("response", response=>{
      if(new URL(response.url()).pathname.startsWith("/api/")){
        api.push([response.status(),new URL(response.url()).pathname]);
        if(response.status()>=400)errors.push(response.status()+" "+response.url());
      }
    });
    const start=Date.now();
    assert.equal((await page.goto(base)).status(),200);
    await page.getByRole("heading",{name:"Markets",exact:true}).waitFor();
    await page.getByRole("link",{name:"View market ORCH"}).waitFor();
    const catalogMs=Date.now()-start;
    const checkWidth=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
    assert(await checkWidth());
    const tradeStart=Date.now();
    await page.getByRole("link",{name:"View market BPT"}).click();
    await page.getByRole("heading",{name:"BPT / CKB"}).waitFor();
    await page.getByRole("heading",{name:"Price chart"}).waitFor();
    await page.getByText(/Confirmed book volume recorded by Brant/).waitFor();
    const load=page.getByRole("button",{name:"Load live depth"});
    async function depth(side){
      const response=page.waitForResponse(r=>r.request().method()==="POST"&&r.request().postDataJSON()?.action==="depth"
        &&r.request().postDataJSON()?.side===side,{timeout:90_000});
      await load.click();
      const resolved=await response;
      const body=await resolved.json();
      assert.equal(resolved.status(),200,JSON.stringify(body));
      assert(body.entries.some(row=>row.levels?.length),JSON.stringify(body));
    }
    await depth("ask");
    await page.getByText(/Executable on loaded levels.*1,?750 BPT/).waitFor();
    const bookMs=Date.now()-tradeStart;
    assert(await checkWidth());
    await page.getByRole("button",{name:"Sell",exact:true}).click();
    await depth("bid");
    await page.getByText(/Executable on loaded levels.*250 BPT/).waitFor();
    await page.getByRole("link",{name:"Manage orders and vaults"}).click();
    await page.getByRole("heading",{name:"Orders and Maker Vaults"}).waitFor();
    assert.match(await page.getByLabel("Token",{exact:true}).locator("option:checked").textContent(),/BPT/);
    await page.getByRole("button",{name:"Add price level"}).click();
    await page.getByText("Price level 2",{exact:true}).waitFor();
    assert(await checkWidth());
    await page.getByRole("link",{name:"Withdraw and recover",exact:true}).click();
    await page.getByRole("button",{name:"Review independent exit"}).waitFor();
    await page.goto(base+"/launch");
    await page.getByRole("button",{name:"Review token launch"}).waitFor();
    await page.getByRole("link",{name:"Import existing token"}).click();
    await page.getByRole("button",{name:"Verify and import"}).waitFor();
    await page.goto(base+"/activity");
    await page.getByRole("heading",{name:"Exchange transactions"}).waitFor();
    await page.goto(base+"/community");
    await page.getByRole("button",{name:"Review community registration"}).waitFor();
    await page.getByRole("button",{name:"切换到简体中文"}).click();
    await page.getByRole("heading",{name:"社区费用"}).waitFor();
    await page.getByRole("button",{name:"Switch to English"}).click();
    const switchTheme=page.getByRole("button",{name:/Switch to (light|dark) theme/});
    const prev=await page.locator("html").getAttribute("data-theme");
    await switchTheme.click();
    await page.locator(prev==="dark"?'html[data-theme="light"]':'html[data-theme="dark"]').waitFor();
    await page.goto(base+"/exchange");
    assert.equal(new URL(page.url()).pathname,"/");
    await page.getByRole("link",{name:"View market ORCH"}).click();
    await page.getByRole("progressbar",{name:"Launch progress"}).waitFor();
    await page.getByRole("button",{name:"Review buy"}).waitFor();
    assert(await checkWidth());
    assert.deepEqual(errors,[]);
    results.push({width,catalogMs,bookMs,apiResponses:api.length,apiErrors:errors});
    await page.close();
  }
  console.log(JSON.stringify(results));
} finally {
  await browser.close();
}
