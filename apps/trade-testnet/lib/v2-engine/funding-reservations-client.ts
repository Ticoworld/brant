export async function fundingReservations(genesis:string,owner:string):Promise<Set<string>> {
  const response=await fetch('/api/v2/funding-reservations',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({genesis,owner}),cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok){
    const data=await response.json().catch(()=>null);
    const code=typeof data?.code==='string'&&/^reservation_[a-z_]+$/.test(data.code)?data.code:'reservation_request_failed';
    const id=typeof data?.requestId==='string'&&/^[a-f0-9-]{36}$/.test(data.requestId)?`, request ${data.requestId}`:'';
    throw Error(`Funding reservation check failed (HTTP ${response.status}, ${code}${id}).`);
  }
  const data=await response.json();
  if(data?.genesis!==genesis||data?.owner!==owner||!Array.isArray(data.points)||data.points.length>100000)throw Error('Funding reservations could not be verified');
  return new Set(data.points.map((point:unknown)=>{
    if(typeof point!=='string')throw Error('Invalid funding reservation');
    const m=/^(0x[0-9a-f]{64}):(0x[0-9a-f]+|[0-9]+)$/i.exec(point);
    if(!m)throw Error('Invalid funding reservation');
    return `${m[1].toLowerCase()}:${BigInt(m[2])}`;
  }));
}
export function assertUnreserved(points:Set<string>,point:{txHash:string;index:string|bigint}){
  if(points.has(`${point.txHash.toLowerCase()}:${BigInt(point.index)}`))throw Error('This CKB is already in use by another transaction or launch. Try again once it confirms.');
}
/** Check a full review. Every input except the wallet's own belongs to the shared market. */
export function assertInputsFree(points:Set<string>,inputs:readonly {outPoint:{txHash:string;index:string|bigint}}[],walletIndex:number){
  assertUnreserved(points,inputs[walletIndex].outPoint);
  for(const {outPoint} of inputs){
    if(points.has(`${outPoint.txHash.toLowerCase()}:${BigInt(outPoint.index)}`))throw Error('Another trade in this market is confirming. Try again in a moment.');
  }
}
