import {ccc} from '@ckb-ccc/core';
import {selectFunding,type FundingCandidate} from './multi-funding.ts';
import {PUDGE_GATE2_ANCHOR} from './pudge-public-registry.ts';

/** One owner, one output, and a fee calculated from the full signed-size template. */
export function prepareConsolidation(candidates:FundingCandidate[],owner:ccc.Script,dep:ccc.CellDepLike,rate:bigint,protectedPoints:string[]){
 if(rate<1000n||rate>200000n)throw Error('Network fee rate unavailable or outside bounds');
 const eligible=selectFunding(candidates,owner.hash(),0n,61n*100_000_000n,()=>0n,[...protectedPoints,`${PUDGE_GATE2_ANCHOR.txHash}:${PUDGE_GATE2_ANCHOR.index}`]);
 // Select all verified eligible candidates up to a fixed transaction bound.
 const excluded=new Set([...protectedPoints,`${PUDGE_GATE2_ANCHOR.txHash}:${BigInt(PUDGE_GATE2_ANCHOR.index)}`].map(v=>{const [h,i]=v.split(':');return `${h.toLowerCase()}:${BigInt(i)}`;}));
 const inputs=candidates.filter(c=>!c.type&&c.data==='0x'&&c.capacity>0n&&ccc.Script.from(c.lock).hash()===owner.hash()&&!excluded.has(`${c.outPoint.txHash.toLowerCase()}:${BigInt(c.outPoint.index)}`)).sort((a,b)=>a.capacity>b.capacity?-1:a.capacity<b.capacity?1:0).slice(0,32);
 if(!eligible.selected.length||inputs.length<2)throw Error('At least two eligible funding Cells are required');
 if(new Set(inputs.map(c=>`${c.outPoint.txHash.toLowerCase()}:${BigInt(c.outPoint.index)}`)).size!==inputs.length)throw Error('Duplicate funding Cell');
 const total=inputs.reduce((sum,c)=>sum+c.capacity,0n);
 const make=(capacity:bigint)=>ccc.Transaction.from({inputs:inputs.map(c=>({previousOutput:c.outPoint})),outputs:[{capacity,lock:owner}],outputsData:['0x'],cellDeps:[dep],witnesses:inputs.map((_,i)=>i===0?ccc.WitnessArgs.from({lock:'0x'+'00'.repeat(65)}).toHex():'0x')});
 const fee=make(total).estimateFee(rate);const transaction=make(total-fee);
 if(fee<=0n||fee>1_000_000n||total-fee<61n*100_000_000n||transaction.estimateFee(rate)!==fee)throw Error('Funding preparation fee or output is invalid');
 return {inputs,total,fee,transaction};
}
