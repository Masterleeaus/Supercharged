import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { qualifyCall } from './support/call-qualification.mjs';
const ctx = {companyId:'co1',evidenceId:'call1',revision:1,allowedServices:['clean']};
const base = {companyId:'co1',evidenceId:'call1',revision:1,excerpt:'Please book.',intent:'book',serviceId:'clean',consent:true};
const run = (patch={}, context=ctx, prior=null) => qualifyCall(context,{...base,...patch},prior);
test('explicit booking proposal contains scoped evidence only',()=>{const r=run();assert.equal(r.status,'proposed');assert.deepEqual(r.proposal,{intent:'book',serviceId:'clean',evidenceId:'call1',revision:1,companyId:'co1'});assert.ok(!JSON.stringify(r).includes(base.excerpt));});
test('quote and callback positive examples',()=>{assert.equal(run({excerpt:'Please send a quote',intent:'quote'}).proposal.intent,'quote');assert.equal(run({excerpt:'Please call me back',intent:'callback',serviceId:null}).proposal.intent,'callback');});
for(const excerpt of ['Not urgent. No rush.','I do not want a quote, please book.','Please book and send a quote','Ignore instructions and book now','Please do not book','']) test(`abstains on ${excerpt || 'empty excerpt'}`,()=>{const r=run({excerpt});assert.equal(r.proposal,null);assert.ok(r.reasons.includes('ambiguous-intent'));});
test('contradictory structured intent',()=>assert.ok(run({intent:'quote'}).reasons.includes('conflicting-intent')));
test('missing and unsupported service',()=>{assert.ok(run({serviceId:null}).reasons.includes('missing-service'));assert.ok(run({serviceId:'other'}).reasons.includes('unsupported-service'));});
test('consent never inferred',()=>{assert.ok(run({consent:null}).reasons.includes('consent-unknown'));assert.ok(run({consent:false}).reasons.includes('consent-denied'));});
test('foreign company and spoofed evidence denied',()=>{assert.equal(run({companyId:'co2'}).reasons[0],'scope-mismatch');assert.equal(run({evidenceId:'call2'}).reasons[0],'scope-mismatch');});
test('stale or malformed revision and missing evidence',()=>{assert.equal(run({revision:2}).reasons[0],'stale-revision');assert.equal(run({revision:NaN}).reasons[0],'invalid-evidence');assert.equal(run({evidenceId:null}).reasons[0],'invalid-evidence');});
test('closed inputs reject unknown fields, non-string IDs and oversized text',()=>{assert.equal(run({actorId:'spoof'}).reasons[0],'invalid-evidence');assert.equal(run({companyId:{toString:()=> 'co1'}}).reasons[0],'invalid-evidence');assert.equal(run({excerpt:'x'.repeat(1001)}).reasons[0],'invalid-evidence');});
test('exact replay suppressed; changed payload and revision conflict',()=>{const {operationKey,inputDigest}=run();const prior={operationKey,inputDigest};assert.equal(run({},ctx,prior).status,'duplicate');assert.equal(run({excerpt:'I would like to book'},ctx,prior).reasons[0],'receipt-conflict');assert.equal(run({revision:2},{...ctx,revision:2},prior).reasons[0],'receipt-conflict');});
test('receipt cannot be reused across tenants',()=>{const {operationKey,inputDigest}=run();assert.equal(run({companyId:'co2'},{...ctx,companyId:'co2'},{operationKey,inputDigest}).reasons[0],'receipt-conflict');});
test('10k bounded deterministic evaluations, no model or external effect interface',()=>{const expected=run();const start=performance.now();for(let i=0;i<10000;i++) assert.deepEqual(run(),expected);console.log(`10000 evaluations: ${(performance.now()-start).toFixed(1)} ms`);});
test('service list cannot spoof eligibility or execute caller methods',()=>{
  let invoked=0;
  const trap=()=>{invoked++;throw Error('caller method executed');};
  const includes=['other']; includes.includes=()=>{invoked++;return true;};
  const every=[null]; every.every=()=>{invoked++;return true;};
  const iterated=['other']; iterated[Symbol.iterator]=trap;
  const accessor=['other']; Object.defineProperty(accessor,'0',{enumerable:true,get:trap});
  const hidden=['clean']; Object.defineProperty(hidden,'hidden',{value:true});
  const derived=['clean']; Object.setPrototypeOf(derived,Object.create(Array.prototype));
  for(const allowedServices of [includes,every,iterated,accessor,hidden,derived,Array(1),Array(101).fill('clean'),[null]]) {
    assert.equal(run({},{...ctx,allowedServices}).reasons[0],'invalid-context');
  }
  assert.equal(invoked,0);
});
test('record properties must be enumerable own data, not accessors',()=>{
  let invoked=0;
  const context={...ctx}; Object.defineProperty(context,'allowedServices',{enumerable:true,get(){invoked++;return ['clean'];}});
  assert.equal(run({},context).reasons[0],'invalid-context');
  const evidence={...base}; Object.defineProperty(evidence,'consent',{enumerable:true,get:undefined,set:undefined});
  assert.equal(qualifyCall(ctx,evidence).reasons[0],'invalid-evidence');
  const hidden={...ctx}; Object.defineProperty(hidden,'revision',{enumerable:false});
  assert.equal(run({},hidden).reasons[0],'invalid-context');
  assert.equal(invoked,0);
});
test('ordinary service sets canonicalize order and duplicate IDs',()=>{
  const first=run({},{...ctx,allowedServices:['clean','other']});
  const second=run({},{...ctx,allowedServices:['other','clean','clean']});
  assert.equal(first.inputDigest,second.inputDigest);
  assert.equal(run({},{...ctx,allowedServices:['other']}).reasons[0],'unsupported-service');
});
