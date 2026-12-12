import {ccc} from '@ckb-ccc/core';
import {decodeCurve,quote} from './curve.ts';
import {verifyInitializationSignature} from './initialization-signature.ts';
import type {Cell} from './transaction.ts';

const STANDARD_LOCK='0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8';
const MAX_U64=(1n<<64n)-1n;
const hash=/^0x[0-9a-f]{64}$/i;

type Participant={funding:Cell;quantity:bigint;maximum:bigint};
type BatchProof={old_root:string;new_root:string;witness:string;tip_outpoint:{tx_hash:string;index:string}};
type BatchInput={
  genesis:string;
  singletons:[Cell,Cell,Cell,Cell];
  participants:Participant[];
  dependencies:ccc.CellDepLike[];
  proof:BatchProof;
  fee:bigint;
};

function littleEndian(value:bigint,bytes:number){
  const result=new Uint8Array(bytes);
  for(let i=0;i<bytes;i++)result[i]=Number((value>>BigInt(i*8))&255n);
  return ccc.hexFrom(result).slice(2);
}

function readU64(bytes:Uint8Array,offset:number){
  return new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getBigUint64(offset,true);
}

/** Constructs the exact review. The caller supplies canonically verified Cells,
 * dependencies and a proof from the authenticated snapshot worker. */
export function buildBatchReview({genesis,singletons,participants,dependencies,proof,fee}:BatchInput){
  if(!hash.test(genesis)||participants.length<2||participants.length>16||fee<=0n||fee>1_000_000n)throw Error('Invalid batch bounds');
  const [market,marker,custody,custodyMarker]=singletons;
  if(!/^0x[0-9a-f]{96}$/i.test(custody.data)||!hash.test(proof.new_root)||
    proof.old_root.toLowerCase()!==`0x${custody.data.slice(34).toLowerCase()}`||
    !ccc.OutPoint.from(custody.outPoint).eq({txHash:proof.tip_outpoint.tx_hash,index:proof.tip_outpoint.index})){
    throw Error('Batch proof does not match live custody');
  }
  const witness=ccc.bytesFrom(proof.witness);
  const count=participants.length;
  const proofStart=12+96*count;
  const prefix=ccc.hexFrom(witness.slice(0,8));
  if(prefix!==`0x544d53310102${count.toString(16).padStart(2,'0')}00`||witness.length<=proofStart||
    new DataView(witness.buffer,witness.byteOffset,witness.byteLength).getUint32(8,true)!==witness.length-proofStart){
    throw Error('Invalid batch witness');
  }
  const inputCells=[...singletons,...participants.map(row=>row.funding)];
  const points=inputCells.map(({outPoint})=>ccc.OutPoint.from(outPoint));
  if(new Set(points.map(point=>`${point.txHash}:${point.index}`)).size!==inputCells.length)throw Error('Duplicate batch input');
  if(inputCells.some(cell=>cell.capacity<0n||cell.capacity>MAX_U64))throw Error('Invalid input capacity');

  const curve=decodeCurve(ccc.Script.from(market.lock as ccc.ScriptLike).args,market.data);
  const owners=new Set<string>();
  let allocated=0n,cost=0n;
  const reviews=participants.map(({funding,quantity,maximum},index)=>{
    const lock=ccc.Script.from(funding.lock as ccc.ScriptLike);
    const owner=lock.hash();
    const start=12+96*index;
    const oldBalance=readU64(witness,start+32);
    const newBalance=readU64(witness,start+64);
    if(lock.codeHash!==STANDARD_LOCK||lock.hashType!=='type'||lock.args.length!==42||funding.type||funding.data!=='0x'||
      owners.has(owner)||ccc.hexFrom(witness.slice(start,start+32))!==owner||
      newBalance-oldBalance!==quantity||readU64(witness,start+72)!==readU64(witness,start+40)+1n){
      throw Error('Batch funding or proof owner mismatch');
    }
    owners.add(owner);
    const amount=quote({...curve,inventory:curve.inventory-allocated},'buy',quantity);
    if(amount>maximum||maximum>MAX_U64)throw Error('Batch price exceeds the reviewed maximum');
    const feeShare=fee/BigInt(count)+(BigInt(index)<fee%BigInt(count)?1n:0n);
    const change=funding.capacity-amount-feeShare;
    const minimumChange=ccc.fixedPointFrom(ccc.CellOutput.from({lock,capacity:0n}).occupiedSize);
    if(change<minimumChange)throw Error('Batch funding cannot return a live change Cell');
    allocated+=quantity;
    cost+=amount;
    return {owner,lock,index:index+4,quantity,amount,maximum,feeShare,change};
  });
  const nextCustody=readU64(ccc.bytesFrom(custody.data),0)+allocated;
  if(nextCustody>MAX_U64||market.capacity+cost>MAX_U64)throw Error('Batch output exceeds contract bounds');
  const output=(cell:Cell,capacity=cell.capacity)=>ccc.CellOutput.from({
    capacity,lock:cell.lock as ccc.ScriptLike,type:cell.type as ccc.ScriptLike|undefined,
  });
  const metadata=reviews.map(row=>[row.quantity,row.maximum,row.feeShare].map(value=>littleEndian(value,8)).join('')).join('');
  const tx=ccc.Transaction.from({
    inputs:points.map(previousOutput=>({previousOutput,since:0n})),
    outputs:[output(market,market.capacity+cost),output(marker),output(custody),output(custodyMarker),
      ...reviews.map(row=>({lock:row.lock,capacity:row.change}))],
    outputsData:[`0x${littleEndian(curve.inventory-allocated,16)}${market.data.slice(34)}`,marker.data as ccc.Hex,
      `0x${littleEndian(nextCustody,16)}${proof.new_root.slice(2)}`,custodyMarker.data as ccc.Hex,
      ...reviews.map(()=>'0x' as const)],
    cellDeps:dependencies,headerDeps:[genesis as ccc.Hex],
    witnesses:[...points.map(()=>'0x' as const),proof.witness as ccc.Hex,`0x${metadata}`],
  });
  return {transaction:tx,participants:reviews,inputLocks:inputCells.map(cell=>({lock:ccc.Script.from(cell.lock as ccc.ScriptLike)}))};
}

type Review={
  transaction:ccc.Transaction;
  inputLocks:{lock:ccc.ScriptLike}[];
  participants:{owner:string;index:number}[];
};

/** Accepts only a wallet's own witness for the exact frozen review. All wallet
 * replies must derive from the original unsigned transaction. */
export function assembleBatchApprovals(review:Review,approvals:ReadonlyMap<string,ccc.Transaction>){
  if(approvals.size!==review.participants.length)throw Error('Batch approvals are incomplete');
  const signed=review.transaction.clone();
  for(const {owner,index} of review.participants){
    const approved=approvals.get(owner);
    if(!approved)throw Error('Missing participant approval');
    verifyInitializationSignature(review.transaction,approved,review.inputLocks,index,owner);
    signed.witnesses[index]=approved.witnesses[index];
  }
  return signed;
}
