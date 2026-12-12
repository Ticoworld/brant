import {randomBytes,createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {isAbsolute} from 'node:path';
import {ccc} from '@ckb-ccc/core';
import {cccA} from '@ckb-ccc/core/advanced';
import {marketNetwork} from '../../../../lib/v2-engine/market-network-server.ts';
import {getPudgeCustodyAnchor} from '../../../../lib/pudge-market-service.ts';
import {readFundingCell} from '../../../../lib/v2-engine/funding.ts';
import {openAtomicLaunchDelivery} from '../../../../lib/v2-engine/atomic-launch-delivery.ts';
import {assertUnreserved} from '../../../../lib/v2-engine/funding-reservations-client.ts';
import {buildBatchReview,assembleBatchApprovals} from '../../../../lib/v2-engine/batch-review.ts';
import {verifyInitializationSignature} from '../../../../lib/v2-engine/initialization-signature.ts';
import {PUDGE_GATE2_ANCHOR} from '../../../../lib/v2-engine/pudge-public-registry.ts';
import type {Cell} from '../../../../lib/v2-engine/transaction.ts';
import type {BatchState,BatchView} from '../../../../lib/v2-engine/batch-state.ts';
import {prepareBatchProof} from '../pudge-proof/service.ts';

export const runtime='nodejs';
const digest=(token:string)=>createHash('sha256').update(token).digest('hex');
const secret=()=>randomBytes(24).toString('hex');
const hash=/^0x[0-9a-f]{64}$/;
const token=/^[a-f0-9]{48}$/;
const decimal=/^[1-9][0-9]{0,19}$/;
const from=cccA.JsonRpcTransformers.transactionTo;
const to=cccA.JsonRpcTransformers.transactionFrom;
type Member={owner:string;credential:string;quantity:string;maximum:string;funding:{txHash:string;index:string};witness?:ccc.Hex};
type StoredReview={transaction:ReturnType<typeof to>;locks:ccc.ScriptLike[];terms:{owner:string;index:number;quantity:string;amount:string;feeShare:string;change:string}[]};
type State={market:string;genesis:string;expires:number;status:'forming'|'review'|'cancelled'|'expired'|'submitting'|'submitted'|'confirmed'|'rejected';members:Member[];review?:StoredReview;hash?:string;block?:string};
let active=0;

function participantView(state:State,member:Member):BatchView{
  const participants=state.members.map((row,index)=>{
    const term=state.review?.terms.find(term=>term.owner===row.owner);
    return {index:term?term.index-4:index,own:row===member,approved:!!row.witness};
  }).sort((a,b)=>a.index-b.index);
  const ownTerms=state.review?.terms.find(row=>row.owner===member.owner);
  const reviewState:BatchState=!member.witness?'awaiting-own-approval':
    participants.every(row=>row.approved)?'ready-to-submit':'awaiting-others';
  const states:Record<State['status'],BatchState>={
    forming:'collecting',review:reviewState,expired:'expired',cancelled:'failed',rejected:'failed',
    submitting:'settling',submitted:'settling',confirmed:'confirmed',
  };
  const batch:BatchView={
    participants,
    participantCount:participants.length,
    ownIndex:participants.find(row=>row.own)!.index,
    expiresAt:new Date(state.expires).toISOString(),
    state:states[state.status],
    cancellation:state.status==='forming'||state.status==='review'?'coordinator-only':'closed',
  };
  if(ownTerms)batch.ownLeg={
    side:'buy',quantity:ownTerms.quantity,
    averagePrice:{shannons:ownTerms.amount,rawQuantity:ownTerms.quantity},
    feeShannons:ownTerms.feeShare,
  };
  if(['submitting','submitted','confirmed','rejected'].includes(state.status))batch.settlementTxHash=state.hash;
  return batch;
}

export function GET(){
  return Response.json({enabled:process.env.BRANT_BATCH_TRADING==='1'&&isAbsolute(process.env.BRANT_LAUNCH_SQLITE_PATH||'')});
}

export async function POST(request:Request){
  const dbPath=process.env.BRANT_LAUNCH_SQLITE_PATH;
  if(process.env.BRANT_BATCH_TRADING!=='1'||!dbPath||!isAbsolute(dbPath))return new Response(null,{status:404});
  const url=new URL(request.url),origin=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  const railway=process.env.RAILWAY_PUBLIC_DOMAIN;
  const expectedOrigin=railway?`https://${railway}`:url.origin;
  const loopback=!railway&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)&&
    site==='same-origin'&&origin===`${url.protocol}//${request.headers.get('host')}`&&
    /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]+)?$/.test(origin||'');
  if((origin!==expectedOrigin&&!loopback)||(site&&site!=='same-origin'))return new Response(null,{status:403});
  if(active>=8)return new Response(null,{status:429,headers:{'Retry-After':'2'}});
  active++;
  let db:DatabaseSync|undefined;
  try{
    const reader=request.body?.getReader();
    if(!reader)throw Error('Missing batch request');
    const chunks:Uint8Array[]=[];
    let size=0;
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>32_768){await reader.cancel();throw Error('Batch request too large');}
      chunks.push(value);
    }
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const network=marketNetwork();
    const rpc=async(method:string,params:unknown[]=[])=>{
      const response=await fetch(network.endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),cache:'no-store',signal:AbortSignal.timeout(12_000)});
      const payload=await response.json();
      if(!response.ok||payload.error)throw Error(`Batch RPC ${method} failed`);
      return payload.result;
    };
    db=new DatabaseSync(dbPath);
    db.exec('PRAGMA busy_timeout=2000; CREATE TABLE IF NOT EXISTS brant_batch_session (id TEXT PRIMARY KEY, version INTEGER NOT NULL, expires INTEGER NOT NULL, state TEXT NOT NULL)');
    const create=body.action==='create';
    const id=create?secret():body.id;
    if(!token.test(id))throw Error('Invalid batch code');
    const row=db.prepare('SELECT version,state FROM brant_batch_session WHERE id=?').get(id) as {version:number;state:string}|undefined;
    if(!create&&!row)return new Response(null,{status:404});
    const state:State=row?JSON.parse(row.state):{market:body.market,genesis:network.genesis,expires:Date.now()+300_000,status:'forming',members:[]};
    if(!hash.test(state.market)||state.genesis!==network.genesis||body.market!==state.market)throw Error('Batch market or network mismatch');
    let version=row?.version??0;
    function save(){
      const changed=db!.prepare('UPDATE brant_batch_session SET version=version+1,state=?,expires=? WHERE id=? AND version=?')
        .run(JSON.stringify(state),state.expires,id,version);
      if(changed.changes!==1)throw Error('Batch updated concurrently. Refresh and retry.');
      version++;
    }
    const isJoin=create||body.action==='join';
    const myCredential=isJoin?secret():body.credential;
    let member=isJoin?undefined:state.members.find(row=>token.test(myCredential)&&row.credential===digest(myCredential));
    if(!member&&!isJoin)return new Response(null,{status:403});
    if(['forming','review'].includes(state.status)&&Date.now()>=state.expires){
      state.status='expired';
      state.members.forEach(row=>delete row.witness);
      save();
    }
    function funding(member:Member){
      const store=openAtomicLaunchDelivery(dbPath!,rpc);
      try{
        const point=member.funding;
        if(ccc.OutPoint.from(point).eq(PUDGE_GATE2_ANCHOR))throw Error('Reserved funding Cell');
        assertUnreserved(new Set(store.fundingReservations(network.genesis,member.owner)),point);
        return readFundingCell(rpc,point,member.owner);
      }finally{store.close();}
    }
    if(isJoin){
      if(state.status!=='forming'||state.members.length>=16)throw Error('Batch is closed to new participants');
      if(!hash.test(body.owner)||!decimal.test(body.quantity)||!decimal.test(body.maximum)||
        BigInt(body.quantity)>0xffffffffn||BigInt(body.maximum)>=(1n<<64n)||
        !hash.test(body.funding?.txHash)||!/^0x[0-9a-f]{1,8}$/.test(body.funding?.index)||
        state.members.some(row=>row.owner===body.owner))throw Error('Invalid batch participant');
      member={owner:body.owner,credential:digest(myCredential),quantity:body.quantity,maximum:body.maximum,funding:body.funding};
      await funding(member);
      state.members.push(member);
      if(create){
        // Bound pending work and retire abandoned unsigned sessions. Uncertain
        // submissions stay available for reconciliation.
        db.exec('DELETE FROM brant_batch_session WHERE expires < CAST(strftime(\'%s\',\'now\') AS INTEGER)*1000 - 86400000 AND json_extract(state,\'$.status\') IN (\'forming\',\'review\',\'expired\',\'cancelled\')');
        const count=db.prepare('SELECT count(*) AS count FROM brant_batch_session').get() as {count:number};
        if(count.count>=4096)throw Error('Batch session capacity reached');
        db.prepare('INSERT INTO brant_batch_session VALUES (?,0,?,?)').run(id,state.expires,JSON.stringify(state));
      }else save();
    }
    if(body.action==='cancel'&&['forming','review'].includes(state.status)){
      state.status='cancelled';
      state.members.forEach(row=>delete row.witness);
      save();
    }
    if(body.action==='freeze'){
      if(state.status!=='forming'||member!==state.members[0]||state.members.length<2)throw Error('Batch needs at least two participants and its coordinator');
      const anchor=await getPudgeCustodyAnchor(state.market);
      if(anchor.market.genesis!==state.genesis)throw Error('Batch market genesis changed');
      const domain=ccc.Script.from(anchor.market.manifest.scripts.custody).args;
      const keyPrefix=ccc.hexFrom(new TextEncoder().encode('TRADE-V2-XUDT-OWNER-KEY-v1'));
      // The custody lock compares derived keys as little-endian integers.
      const members=state.members.map(member=>{
        const key=ccc.hashCkb(`${keyPrefix}${domain.slice(2)}${member.owner.slice(2)}`);
        return {member,order:Buffer.from(key.slice(2),'hex').reverse()};
      }).sort((a,b)=>Buffer.compare(a.order,b.order)).map(row=>row.member);
      const proofRequest=new Request(request.url,{method:'POST',headers:{origin:expectedOrigin,'content-type':'application/json','x-real-ip':request.headers.get('x-real-ip')||''},
        body:JSON.stringify({manifest:anchor.market.manifest,owner:state.members[0].owner,side:'buy',quantity:'1'})});
      const result=await prepareBatchProof(proofRequest,members.map(row=>[row.owner,row.quantity]));
      if(!result.ok)return result;
      const {proof,cells,points}=await result.json();
      if(JSON.stringify(points)!==JSON.stringify(anchor.points))throw Error('Market changed. Prepare a new review.');
      const singletons=cells.map((cell:{output:Parameters<typeof cccA.JsonRpcTransformers.cellOutputTo>[0];data:string},index:number)=>{
        const output=cccA.JsonRpcTransformers.cellOutputTo(cell.output);
        return {...output,capacity:BigInt(output.capacity),data:cell.data,outPoint:{txHash:points[index].tx_hash,index:points[index].index}};
      }) as [Cell,Cell,Cell,Cell];
      const deps=anchor.market.manifest.deps;
      const secp=anchor.market.manifest.secpDependency;
      if(!secp)throw Error('Batch requires a verified standard lock dependency');
      const inputs=await Promise.all(members.map(async row=>({funding:await funding(row),quantity:BigInt(row.quantity),maximum:BigInt(row.maximum)})));
      const review=buildBatchReview({genesis:state.genesis,singletons,participants:inputs,
        dependencies:[secp,...['market_smt','marker_candidate','custody_smt','custody_marker','xudt'].map(name=>deps[name])],
        proof,fee:1_000_000n});
      state.review={transaction:to(review.transaction),locks:review.inputLocks.map(({lock})=>lock),
        terms:review.participants.map(({owner,index,quantity,amount,feeShare,change})=>({owner,index,quantity:String(quantity),amount:String(amount),feeShare:String(feeShare),change:String(change)}))};
      state.hash=review.transaction.hash();
      state.status='review';
      state.expires=Date.now()+120_000;
      save();
    }
    const transaction=state.review&&ccc.Transaction.from(from(state.review.transaction));
    const inputLocks=state.review?.locks.map(lock=>({lock}));
    const term=state.review?.terms.find(row=>row.owner===member?.owner);
    if(body.action==='approve'){
      if(state.status!=='review'||!transaction||!inputLocks||!term||body.hash!==state.hash)throw Error('Batch review expired or changed');
      const approved=ccc.Transaction.from(from(body.transaction));
      verifyInitializationSignature(transaction,approved,inputLocks,term.index,term.owner);
      member!.witness=approved.witnesses[term.index];
      save();
    }
    if(body.action==='submit'){
      if(state.status!=='review'||!transaction||!inputLocks||member!==state.members[0]||body.hash!==state.hash||state.members.some(row=>!row.witness))throw Error('Batch needs every approval for this review');
      const approvals=new Map(state.review!.terms.map(({owner,index})=>{
        const approved=transaction.clone();
        approved.witnesses[index]=state.members.find(row=>row.owner===owner)!.witness!;
        return [owner,approved];
      }));
      const signed=assembleBatchApprovals({transaction,inputLocks,participants:state.review!.terms},approvals);
      const singletonInputs=transaction.inputs.slice(0,4);
      const live=await Promise.all(singletonInputs.map(({previousOutput})=>rpc('get_live_cell',
        [{tx_hash:previousOutput.txHash,index:ccc.numToHex(previousOutput.index)},false])));
      if(live.some(cell=>cell?.status==='dead')){
        state.status='cancelled';
        state.members.forEach(row=>delete row.witness);
        save();
        throw Error('The market changed. Start a new batch and review its current price.');
      }
      if(live.some(cell=>cell?.status!=='live'))throw Error('Could not verify market inputs. Retry shortly.');
      await Promise.all(state.members.map(funding));
      if(await rpc('get_block_hash',['0x0'])!==state.genesis||Date.now()>=state.expires)throw Error('Batch network or review changed');
      const estimate=await rpc('estimate_cycles',[to(signed)]);
      if(!estimate?.cycles||BigInt(estimate.cycles)<=0n)throw Error('Batch VM validation failed');
      if(Date.now()>=state.expires)throw Error('Batch review expired');
      state.status='submitting';
      save();
      const sent=await rpc('send_transaction',[to(signed),'passthrough']);
      if(sent!==state.hash)throw Error('Submission requires reconciliation');
      state.status='submitted';
      save();
    }
    if(body.action==='status'&&state.hash&&['submitting','submitted','confirmed'].includes(state.status)){
      const receipt=await rpc('get_transaction',[state.hash]);
      if(receipt?.tx_status?.status==='rejected'){state.status='rejected';save();}
      if(receipt?.tx_status?.status==='committed'){
        const {block_number,block_hash}=receipt.tx_status;
        const block=await rpc('get_block_by_number',[block_number]);
        const exact=block?.header?.hash===block_hash&&block.transactions.some((tx:typeof receipt.transaction)=>
          tx.hash===state.hash&&ccc.Transaction.from(from(tx)).hash()===state.hash&&
          state.review!.terms.every(({owner,index})=>state.members.find(row=>row.owner===owner)!.witness===tx.witnesses[index])&&
          transaction!.witnesses.every((witness,index)=>index>=4&&index<transaction!.inputs.length||witness===tx.witnesses[index]));
        if(exact&&await rpc('get_block_hash',[block_number])===block_hash){
          if(state.block!==block_hash){state.status='confirmed';state.block=block_hash;save();}
        }else if(state.status==='confirmed'){state.status='submitting';delete state.block;save();}
      }else if(state.status==='confirmed'){state.status='submitting';delete state.block;save();}
    }
    const review=state.review&&{transaction:state.review.transaction,terms:state.review.terms};
    return Response.json({id,credential:isJoin?myCredential:undefined,status:state.status,count:state.members.length,
      approvals:state.members.filter(row=>row.witness).length,approved:!!member?.witness,coordinator:member===state.members[0],
      expires:state.expires,hash:state.hash,block:state.block,review,batch:participantView(state,member!)},{headers:{'Cache-Control':'no-store'}});
  }catch(error){
    return Response.json({error:error instanceof Error?error.message:'Batch unavailable'},{status:409,headers:{'Cache-Control':'no-store'}});
  }finally{db?.close();active--;}
}
