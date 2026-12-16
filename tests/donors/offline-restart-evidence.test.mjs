import test from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {classifyRestart} from './support/offline-restart-evidence.mjs';
const scope={company:'c',actor:'a',device:'d',operation:'op',assignment:'j',effectKey:'effect',inputDigest:'a'.repeat(64),assignmentRevision:3};
const context=(phase='prepared')=>({...scope,version:4,generation:2,phase,authorization:'permitted',asOf:1000});
const checkpoint=(phase='prepared')=>({...scope,schema:1,version:4,generation:2,phase,observedAt:900});
const receipt=(outcome='committed')=>({...scope,generation:2,receiptId:'receipt',outcome,recordedAt:950});
const run=(phase='prepared',r=null)=>classifyRestart(context(phase),checkpoint(phase),r);
test('prepared checkpoint proposes reservation only, without effect or mutation',()=>{
 const c=context(),p=checkpoint(),before=JSON.stringify([c,p]),x=classifyRestart(c,p);
 assert.equal(x.kind,'claim-proposal');assert.deepEqual(x.next,{version:5,generation:3});assert.equal(x.requiresFreshAuthorization,true);assert.equal(JSON.stringify([c,p]),before);
});
test('missing context, schema and forged local completion fail closed',()=>{
 assert.equal(classifyRestart(null,checkpoint()).kind,'hold');const p=checkpoint();delete p.schema;assert.equal(classifyRestart(context(),p).reason,'invalid-checkpoint');
 assert.equal(classifyRestart(context(),checkpoint('completed')).reason,'stale-or-conflicting-state');assert.equal(run('completed').kind,'reconcile');
});
test('interrupted send and rejected/terminal checkpoints need authoritative receipt',()=>{
 for(const phase of ['dispatching','reconcile','completed','rejected']) assert.equal(run(phase).reason,'authoritative-receipt-required');
 assert.equal(run('dispatching',receipt()).kind,'committed-evidence');assert.equal(run('reconcile',receipt('unknown')).reason,'unknown-effect');
 assert.equal(run('reconcile',receipt('not-applied')).reason,'confirmed-not-applied-review');
 assert.equal(run('completed',receipt('not-applied')).kind,'hold');assert.equal(run('rejected',receipt()).kind,'hold');assert.equal(run('prepared',receipt()).kind,'hold');
});
test('foreign scope, changed payload and assignment revisions refuse evidence',()=>{
 for(const k of ['company','actor','device','operation','assignment','effectKey','inputDigest','assignmentRevision']){
  assert.equal(classifyRestart(context(),{...checkpoint(),[k]:'other'}).reason,'scope-or-revision-conflict');
  assert.equal(classifyRestart(context('reconcile'),checkpoint('reconcile'),{...receipt(),[k]:'other'}).reason,'invalid-canonical-receipt');
 }
 for(const assignmentRevision of [2,4,null]) assert.equal(classifyRestart(context(),{...checkpoint(),assignmentRevision}).kind,'hold');
});
test('receipt identity, generation, timing and shape bound; no HTTP success shortcut',()=>{
 for(const r of [{ok:true},{...receipt(),generation:1},{...receipt(),recordedAt:1001},{...receipt(),receiptId:''},{...receipt(),outcome:'success'}]) assert.equal(run('reconcile',r).kind,'hold');
});
test('revocation and missing authorization precede receipt or claim',()=>{
 for(const authorization of ['revoked','unknown',true]) assert.equal(classifyRestart({...context('reconcile'),authorization},checkpoint('reconcile'),receipt()).reason,'permission-unavailable');
});
test('stale state, invalid numeric evidence and exhausted fencing',()=>{
 for(const patch of [{generation:1},{version:3},{phase:'dispatching'}]) assert.equal(classifyRestart(context(),{...checkpoint(),...patch}).reason,'stale-or-conflicting-state');
 for(const patch of [{generation:NaN},{version:'4'},{observedAt:1001},{observedAt:-1}]) assert.equal(classifyRestart(context(),{...checkpoint(),...patch}).kind,'hold');
 const generation=2147483647;assert.equal(classifyRestart({...context(),generation},{...checkpoint(),generation}).reason,'fence-exhausted');
});
test('ordinary detached boundary rejects accessor, prototype and extra fields',()=>{
 let called=false;const p={...checkpoint()};Object.defineProperty(p,'phase',{enumerable:true,get(){called=true;return 'prepared';}});assert.equal(classifyRestart(context(),p).kind,'hold');assert.equal(called,false);
 assert.equal(classifyRestart(context(),Object.create(checkpoint())).kind,'hold');assert.equal(classifyRestart(context(),{...checkpoint(),verified:true}).kind,'hold');
});
test('synthetic atomic CAS harness: exactly one winner and stale claimant rejected',()=>{
 const a=run(),b=run();assert.deepEqual(a,b);let current={...a.expected};
 function atomicModel(proposal){if(JSON.stringify(current)!==JSON.stringify(proposal.expected))return false;current={...current,...proposal.next};return true;}
 assert.equal(atomicModel(a),true);assert.equal(atomicModel(b),false);
 assert.equal(classifyRestart({...context(),version:5,generation:3},checkpoint()).reason,'stale-or-conflicting-state');
 // This is a sequential model of an atomic operation, not real cross-tab proof.
});
test('10k deterministic evaluations, no model calls or I/O',t=>{
 const c=context(),p=checkpoint(),expected=classifyRestart(c,p),start=performance.now();for(let i=0;i<10000;i++)assert.deepEqual(classifyRestart(c,p),expected);
 t.diagnostic(`10000 evaluations: ${(performance.now()-start).toFixed(2)} ms including assertions`);
});
