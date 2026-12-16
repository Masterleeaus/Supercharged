import test from 'node:test';
import assert from 'node:assert/strict';
await import('../engines/loader-hook.mjs');
const {OfflineVisitQueue,completionDraft,checkedVisit}=await import('../../client/src/lib/offline-visit-queue.ts');
const {MemoryStore}=await import('../../server/engines/interaction/offline/memory-store.ts');
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const companyId=id(1),actorId=id(2),deviceId=id(3),jobId=id(4),visitId=id(5),assignedUserId=id(6);
const scope={companyId,actorId,deviceId},secret='a'.repeat(64);
const visit={companyId,id:visitId,jobId,assignedUserId,title:'Clean',status:'in_progress',jobStatus:'in_progress',revision:'1797379200.000000',completedAt:null,completionNote:null};
const note='Work complete';
const done={...visit,status:'completed',completedAt:'2026-12-16T00:00:00Z',completionNote:note,revision:'1797379201.000000'};
function setup(){
 const store=new MemoryStore();let chain=Promise.resolve(),clock=Date.now()+1000,authorized=true;
 const exclusive=fn=>{const p=chain.then(fn);chain=p.catch(()=>{});return p;};
 const create=(overrides={})=>new OfflineVisitQueue({...scope,...overrides},store,secret,exclusive,()=>{if(!authorized)throw Error('session changed');},()=>clock);
 return {store,create,advance:n=>{clock+=n;},deny:()=>{authorized=false;}};
}
async function sync(q,id,transport){const item=(await q.items()).find(x=>x.id===id);assert.ok(item);return q.syncOne(id,transport,item.editVersion);}
test('encrypted outbox uses existing scoped engine and rejects competing visit drafts',async()=>{
 const s=setup(),q=s.create(),id=await q.enqueue(visit,note);
 const rows=await s.store.all();assert.equal(rows.length,1);assert.equal(rows[0].id,id);assert.equal(rows[0].status,'pending');assert.ok(!JSON.stringify(rows).includes(note));
 assert.equal((await q.items())[0].draft.note,note);
 await assert.rejects(q.enqueue(visit,'Different'),/already has queued/);
 await assert.rejects(s.create({actorId:'different'}).items(),/scope changed/);
});
test('uncertain send and restart only reconcile, never resend',async()=>{
 const s=setup(),q=s.create(),id=await q.enqueue(visit,note);let sends=0;
 await sync(q,id,{read:async()=>visit,complete:async()=>{sends++;throw Error('lost response');}});
 assert.equal((await q.items())[0].status,'reconcile');
 const restarted=s.create();
 await sync(restarted,id,{read:async()=>visit,complete:async()=>{sends++;}});
 assert.equal(sends,1);assert.equal((await restarted.items())[0].status,'reconcile');
 await sync(restarted,id,{read:async()=>done,complete:async()=>{sends++;}});
 assert.equal(sends,1);assert.equal((await restarted.items())[0].status,'verified');
});
test('HTTP success without verified matching outcome cannot mark completion',async()=>{
 const s=setup(),q=s.create(),id=await q.enqueue(visit,note);
 await sync(q,id,{read:async()=>visit,complete:async()=>({ok:true})});
 assert.equal((await q.items())[0].status,'reconcile');
});
test('pre-dispatch retries are bounded and clock rollback cannot accelerate them',async()=>{
 const s=setup(),q=s.create(),id=await q.enqueue(visit,note);let reads=0,sends=0;
 const t={read:async()=>{reads++;throw Error('offline');},complete:async()=>{sends++;}};
 await sync(q,id,t);await sync(q,id,t);assert.equal(reads,1);assert.equal(sends,0);
 s.advance(-1);await assert.rejects(sync(q,id,t),/clock changed/);s.advance(30001);
 for(let n=0;n<3;n++){await sync(q,id,t);s.advance(30000);}
 assert.equal(reads,4);assert.equal((await q.items())[0].status,'held');assert.equal(sends,0);
});
test('serialized competing sends and stale assignment never duplicate dispatch',async()=>{
 const s=setup(),a=s.create(),b=s.create(),id=await a.enqueue(visit,note);let sends=0;
 const t={read:async()=>visit,complete:async()=>{sends++;return {outcome:'committed',visit:done};}};
 await Promise.all([sync(a,id,t),sync(b,id,t)]);assert.equal(sends,1);assert.equal((await a.items())[0].status,'verified');
 const s2=setup(),q=s2.create(),j=await q.enqueue(visit,note);
 await sync(q,j,{read:async()=>({...visit,revision:'1797379202.000000'}),complete:async()=>{sends++;}});
 assert.equal(sends,1);assert.equal((await q.items())[0].status,'reconcile');
 s2.deny();await assert.rejects(q.items(),/session changed/);
});
test('restart with persisted sending state checks canonical outcome, not pending queue',async()=>{
 const s=setup(),q=s.create(),id=await q.enqueue(visit,note),e=await s.store.get(id);
 await s.store.put(id,{...e,status:'syncing',attempts:1});
 const restarted=s.create();let sends=0;
 await sync(restarted,id,{read:async()=>done,complete:async()=>{sends++;}});
 assert.equal(sends,0);assert.equal((await restarted.items())[0].status,'verified');
 assert.throws(()=>completionDraft({...visit,status:'completed'},note));
 assert.throws(()=>checkedVisit({...visit,companyId:id},companyId));
});

test('pending draft edits are encrypted, version-bound and preserve divergent edits',async()=>{
 const s=setup(),a=s.create(),b=s.create(),id=await a.enqueue(visit,note);
 const base=(await a.items())[0];
 const first=await a.editPending(id,base.editVersion,base.draft.note,'First edit');
 assert.equal(first.status,'saved');assert.notEqual(first.current.editVersion,base.editVersion);
 assert.ok(!JSON.stringify(await s.store.all()).includes('First edit'));
 const conflicting=await b.editPending(id,base.editVersion,base.draft.note,'Second edit');
 assert.equal(conflicting.status,'conflict');assert.equal(conflicting.current.draft.note,'First edit');
 assert.equal((await b.items())[0].draft.note,'First edit');
 const converged=await b.editPending(id,base.editVersion,base.draft.note,'First edit');
 assert.equal(converged.status,'unchanged');
 const resolved=await b.editPending(id,conflicting.current.editVersion,conflicting.current.draft.note,'Second edit');
 assert.equal(resolved.status,'saved');
 assert.equal((await a.items())[0].draft.note,'Second edit');
 let sends=0;
 await assert.rejects(a.syncOne(id,{read:async()=>visit,complete:async()=>{sends++;}},base.editVersion),/changed/);
 await assert.rejects(a.remove(id,base.editVersion),/changed/);
 assert.equal(sends,0);
 assert.equal((await a.items()).length,1);
});
test('uncertain or committed evidence cannot be rewritten as a draft',async()=>{
 const s=setup(),q=s.create(),id=await q.enqueue(visit,note);
 const base=(await q.items())[0];
 await sync(q,id,{read:async()=>visit,complete:async()=>{throw Error('lost response');}});
 await assert.rejects(q.editPending(id,base.editVersion,note,'Different'),/editing is disabled/);
 await sync(q,id,{read:async()=>done,complete:async()=>{throw Error('unexpected send');}});
 await assert.rejects(q.editPending(id,base.editVersion,note,'Different'),/editing is disabled/);
 assert.equal((await q.items())[0].draft.note,note);
});
