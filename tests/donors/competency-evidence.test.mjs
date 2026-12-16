import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { projectCompetency } from './support/competency-evidence.mjs';
const context = {company:'c1',worker:'w1',capability:'clean',requirementVersion:2,asOf:1000,actor:'a1',access:'allowed',source:'skills',issuers:['assessor']};
const row = {company:'c1',worker:'w1',capability:'clean',requirementVersion:2,id:'e1',source:'skills',issuer:'assessor',assessmentRef:'a2',issuedAt:500,expiresAt:1500,revokedAt:null,assessment:'pass',review:'accepted'};
const run = (rows=[row], c={}) => projectCompetency({...context,...c},rows);
test('current accepted assessment yields minimal read-only evidence, not assignment',()=>{
  assert.deepEqual(run(),{state:'verified',reason:'current-accepted-assessment',renewalReview:false,requiresCanonicalRecheck:true});
  assert.equal(run([]).state,'unknown'); assert.equal(run([{...row,review:'pending'}]).state,'evidenced');
  assert.equal(run([{...row,assessment:'fail'}]).state,'evidenced');
});
test('foreign child, worker and capability cannot contribute proof',()=>{
  for(const patch of [{company:'c2'},{worker:'w2'},{capability:'other'}]) assert.equal(run([row,{...row,id:'e2',...patch}]).reason,'scope-mismatch');
});
test('expiry inclusive boundary and as-of policy',()=>{
  assert.equal(run([row],{asOf:1499}).state,'verified');assert.equal(run([row],{asOf:1500}).state,'expired');assert.equal(run([row],{asOf:1600}).renewalReview,true);
});
test('revocation at or before as-of supersedes accepted evidence',()=>{
  for(const revokedAt of [600,1000]) assert.equal(run([row,{...row,id:'e2',revokedAt}]).state,'revoked');
  assert.equal(run([{...row,revokedAt:1001}]).reason,'invalid-time');
});
test('missing canonical source, unknown issuer or unauthorized actor fails closed',()=>{
  assert.equal(run([row],{source:null}).reason,'source-not-established');assert.equal(run([row],{issuers:[]}).reason,'source-not-established');
  assert.equal(run([{...row,issuer:'unknown'}]).reason,'untrusted-source');assert.equal(run([{...row,assessmentRef:''}]).reason,'invalid-evidence');
  assert.equal(run([row],{access:'denied'}).reason,'access-not-established');assert.equal(run([row],{actor:''}).reason,'invalid-context');
});
test('same evidence deduplicated; conflicting duplicate and stale requirements fail',()=>{
  assert.deepEqual(run([row,{...row}]),run());assert.equal(run([row,{...row,expiresAt:2000}]).reason,'conflicting-evidence');
  assert.equal(run([{...row,requirementVersion:1}]).reason,'stale-requirement');
});
test('malformed dates, proficiency and caller-certified flags never upgrade proof',()=>{
  for(const issuedAt of [NaN,Infinity,-1,1.5,'500',1001]) assert.equal(run([{...row,issuedAt}]).reason,'invalid-time');
  assert.equal(run([{...row,expiresAt:500}]).reason,'invalid-time');assert.equal(run([{...row,assessment:0.9}]).reason,'invalid-assessment');
  assert.equal(run([{...row,verified:true}]).reason,'invalid-evidence');assert.equal(run([{...row,performance:99}]).reason,'invalid-evidence');
});
test('bounded detached projections reject getters, sparse/custom arrays and inherited rows',()=>{
  let called=false;const bad={...row,get assessment(){called=true;return 'pass';}};
  assert.equal(run([bad]).reason,'invalid-evidence');assert.equal(run([Object.create(row)]).reason,'invalid-evidence');
  const list=[row];list[Symbol.iterator]=function*(){called=true;yield row;};assert.equal(run(list).reason,'invalid-evidence-list');
  assert.equal(run(new Array(1)).reason,'invalid-evidence-list');assert.equal(run(Array(201).fill(row)).reason,'invalid-evidence-list');assert.equal(called,false);
});
test('10k deterministic evaluations; no writes, model or provider dependency',t=>{
  const before=JSON.stringify(row), expected=run(), start=performance.now();for(let i=0;i<10000;i++) assert.deepEqual(run(),expected);
  assert.equal(JSON.stringify(row),before);t.diagnostic(`10000 evaluations: ${(performance.now()-start).toFixed(2)} ms including assertions`);
});
