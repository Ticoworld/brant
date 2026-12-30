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
  if(points.has(`${point.txHash.toLowerCase()}:${BigInt(point.index)}`))throw Error('Funding is reserved by a launch. Cancel or reconcile it before spending.');
}
