import assert from 'node:assert/strict';
import {formatTokenAmount,parseTokenAmount} from '../lib/v2-engine/denomination.ts';
import {launchBudgetTerms} from '../lib/v2-engine/launch-terms.ts';
import {maximumWholeTokens} from '../app/trader/trade-budget.ts';
import {quote,boundaryQuotes} from '../lib/v2-engine/curve.ts';
import {PUDGE_TRADE_FEE} from '../lib/v2-engine/market-capacity.ts';
import {normalizeLaunchMetadata} from '../lib/v2-engine/launch-metadata.ts';

const supply=1_000_000n,base=1_000_000n,step=4n;
assert.equal(quote({supply,base,step,inventory:supply},'buy',supply),2_999_998_000_000n);
for(const sold of [0n,500_000n,999_999n]) for(const budget of [1n,10n,21n,50n,100n,250n,1000n]) {
 const total=budget*100_000_000n,inventory=supply-sold;
 const market={inventory:String(inventory),curve:{base:String(base),step:String(step),supply:String(supply)}} as Parameters<typeof maximumWholeTokens>[0];
 const available=total-PUDGE_TRADE_FEE,quantity=maximumWholeTokens(market,available);
 const curve={base,step,supply,inventory};
 if(quantity) assert(quote(curve,'buy',quantity)+PUDGE_TRADE_FEE<=total);
 if(quantity<inventory) assert(quote(curve,'buy',quantity+1n)+PUDGE_TRADE_FEE>total);
}
for(const raw of [0n,1n,99n,100n,12345n,1_000_000n]) assert.equal(parseTokenAmount(formatTokenAmount(raw,2),2),raw);
for(const value of ['1.001','-1','1e2','.1','1.','01','1.0']) assert.throws(()=>parseTokenAmount(value,0));
assert.throws(()=>parseTokenAmount('1.001',2));
assert.equal(parseTokenAmount('12.34',2),1234n);
for (const balance of [1n,99n,100n,12345n]) {
  for (const percent of [25n,50n,75n,100n]) {
    const part=balance*percent/100n;
    assert.equal(parseTokenAmount(formatTokenAmount(part,2),2),part);
    if(percent===100n) assert.equal(part,balance);
  }
}
const exhausted={base,step,supply,inventory:0n};
assert.throws(()=>quote(exhausted,'buy',1n));
assert.equal(boundaryQuotes(exhausted).buyOneShannons,'0');
assert.equal(boundaryQuotes({...exhausted,inventory:supply}).sellOneShannons,'0');
assert.equal(quote(exhausted,'sell',supply),quote({...exhausted,inventory:supply},'buy',supply));
assert.throws(()=>quote({...exhausted,inventory:supply},'sell',1n));
const old=normalizeLaunchMetadata({name:'Old',ticker:'OLD'});
assert.equal(JSON.stringify(old),'{"name":"Old","ticker":"OLD","description":"","link":""}');
assert.equal(normalizeLaunchMetadata({...old,decimals:2}).decimals,2);
assert.throws(()=>normalizeLaunchMetadata({...old,decimals:9}));
assert.equal(launchBudgetTerms('1').supply,supply);
console.log('TP01 arithmetic and historical metadata shape passed');
