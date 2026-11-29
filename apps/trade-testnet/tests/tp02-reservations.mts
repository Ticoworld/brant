import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openAtomicLaunchDelivery} from '../lib/v2-engine/atomic-launch-delivery.ts';

const path=join(mkdtempSync(join(tmpdir(),'brant-tp02-')),'test.sqlite');
const noRpc=async()=>{throw Error('Unexpected RPC');};
let store=openAtomicLaunchDelivery(path,noRpc);store.close();
let db=new DatabaseSync(path);
const genesis='0x'+'11'.repeat(32),owner='0x'+'22'.repeat(32),other='0x'+'33'.repeat(32);
const market=(i:number)=>'0x'+i.toString(16).padStart(64,'0');
const point=(i:number)=>'0x'+(1000+i).toString(16).padStart(64,'0')+':0';
for(let i=1;i<=60;i++){
 const snapshot={genesis,owner,market:market(i),state:'submitted',signed:{},expiresAt:1,inputs:[]};
 db.prepare('INSERT INTO atomic_launch_delivery VALUES(?,?,?)').run(market(i),market(i),JSON.stringify(snapshot));
 db.prepare('INSERT INTO atomic_launch_funding VALUES(?,?)').run(genesis+':'+point(i),market(i));
}
db.prepare('INSERT INTO atomic_launch_delivery VALUES(?,?,?)').run(market(61),market(61),JSON.stringify({genesis,owner:other,market:market(61),state:'submitted',signed:{}}));
db.prepare('INSERT INTO atomic_launch_funding VALUES(?,?)').run(genesis+':'+point(61),market(61));
db.prepare('INSERT INTO atomic_launch_delivery VALUES(?,?,?)').run(market(62),market(62),JSON.stringify({genesis,owner,market:market(62),state:'reviewed',reviewId:'expired',expiresAt:1}));
db.prepare('INSERT INTO atomic_launch_funding VALUES(?,?)').run(genesis+':'+point(62),market(62));
db.exec('CREATE TABLE shared_launch(market_key TEXT PRIMARY KEY,anchor_key TEXT NOT NULL,plan TEXT NOT NULL,journal TEXT NOT NULL)');
db.prepare('INSERT INTO shared_launch VALUES(?,?,?,?)').run('legacy-a',genesis+':'+point(63),'{}',JSON.stringify({genesis,owner}));
db.prepare('INSERT INTO shared_launch VALUES(?,?,?,?)').run('legacy-b',genesis+':'+point(64),'{}',JSON.stringify({genesis,owner:other}));
db.close();
store=openAtomicLaunchDelivery(path,noRpc);
const points=store.fundingReservations(genesis,owner);
assert.equal(points.length,61);
assert(points.includes(point(1))&&points.includes(point(60)));
assert(points.includes(point(63))&&!points.includes(point(64)));
assert(!points.includes(point(61))&&!points.includes(point(62)));
assert.throws(()=>store.cancel(market(1),owner,undefined),/superseded|reconciled/);
store.close();
db=new DatabaseSync(path);assert.equal(db.prepare('SELECT count(*) n FROM atomic_launch_funding').get()!.n,61);db.close();
console.log('TP02 owner-scoped reservations, submitted retention and expiry passed');
