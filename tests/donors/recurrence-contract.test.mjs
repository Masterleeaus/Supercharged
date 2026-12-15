import test from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {isPlaceTimezone,resolveLocalTime} from '../../server/modules/chatbot/bookings/local-time.ts';
import {planRecurrence} from './support/recurrence-contract.mjs';
const context={company:'c',series:'s',version:1};
const seam={isPlaceTimezone,resolveLocalTime};
const schedule={...context,anchor:'2026-01-31',at:'09:00',zone:'Australia/Melbourne',frequency:'monthly',interval:1,count:4,endDate:null,shortMonth:'clamp',gap:'review',fold:'review',paused:false};
const window=(from='2026-02-01',through='2026-03-03',now=0)=>({from,through,now});
const fixture=(changes={})=>({schedule,window:window(),exceptions:[],receipts:[],availability:[],...changes});
const run=(changes={},ctx=context)=>planRecurrence(ctx,fixture(changes),seam);
const row=(original)=>JSON.stringify(['c','s',original]);
const ex=(original,kind,target)=>({...context,occurrenceId:row(original),kind,target});
const localTime=(date,at='09:00')=>`${date}T${at}`;
const dates=x=>x.map(r=>r.originalLocal.slice(0,10));
const single=(s,w)=>run({schedule:{...schedule,...s},window:w});
const base=()=>run()[0];
const evidence=(r,state)=>({...context,occurrenceId:r.occurrenceId,effectiveLocal:r.effectiveLocal,dueAt:r.dueAt,state});
test('Jan 31 clamps to Feb 28, March retains original day; skip does not overflow',()=>{
  assert.deepEqual(dates(run()),['2026-02-28']);
  assert.deepEqual(dates(run({window:window('2026-03-01','2026-03-31')})),['2026-03-31']);
  assert.deepEqual(run({schedule:{...schedule,shortMonth:'skip'}}),[]);
  assert.deepEqual(dates(single({anchor:'2028-01-31'},window('2028-02-01','2028-02-29'))),['2028-02-29']);
});
test('Melbourne daily wall clock across DST spring change is 23 hours apart',()=>{
  const r=single({anchor:'2026-10-03',frequency:'daily',count:3},window('2026-10-03','2026-10-05'));
  assert.equal(r[1].dueAt-r[0].dueAt,23*3600000);assert.equal(r[2].dueAt-r[1].dueAt,24*3600000);
});
test('weekly recurrence preserves wall time',()=>{
  const r=single({anchor:'2026-09-27',frequency:'weekly',count:2},window('2026-09-27','2026-10-04'));
  assert.equal(r[1].dueAt-r[0].dueAt,167*3600000);
});
test('nonexistent and ambiguous local booking requires review by default; explicit policy supported',()=>{
  const gap={anchor:'2026-10-04',frequency:'daily',count:1,at:'02:30'};
  assert.equal(single(gap,window('2026-10-04','2026-10-04'))[0].state,'review-gap');
  assert.equal(single({...gap,gap:'skip'},window('2026-10-04','2026-10-04'))[0].state,'skipped-gap');
  const fold={...gap,anchor:'2026-04-05'};
  assert.equal(single(fold,window('2026-04-05','2026-04-05'))[0].state,'review-fold');
  const r=single({...fold,fold:'earlier'},window('2026-04-05','2026-04-05'))[0];
  assert.equal(r.dueAt,Date.parse('2026-04-04T15:30:00Z'));
});
test('count includes skipped positions and end bound limits series',()=>{
  assert.deepEqual(run({schedule:{...schedule,shortMonth:'skip',count:2},window:window('2026-03-01','2026-03-31')}),[]);
  assert.deepEqual(run({schedule:{...schedule,endDate:'2026-02-27'}}),[]);
  assert.throws(()=>run({exceptions:[ex('2026-05-31T09:00','cancel',null)]}),/occurrence/);
});
test('cancellation and moved occurrence preserve logical original identity',()=>{
  const original='2026-02-28T09:00';const e=ex(original,'move','2026-03-02T10:00');const r=run({exceptions:[e,{...e}]})[0];
  assert.equal(r.occurrenceId,row(original));assert.equal(r.effectiveLocal,e.target);assert.equal(run({exceptions:[ex(original,'cancel',null)]})[0].state,'cancelled');
  assert.throws(()=>run({exceptions:[e,{...e,target:'2026-03-03T10:00'}]}),/changed-evidence/);
});
test('moves into window from outside, out of window, collision and end date',()=>{
  assert.equal(run({exceptions:[ex('2026-01-31T09:00','move','2026-02-03T09:00')]}).length,2);
  assert.deepEqual(run({exceptions:[ex('2026-02-28T09:00','move','2026-03-04T09:00')]}),[]);
  const r=run({exceptions:[ex('2026-01-31T09:00','move','2026-02-28T09:00')]});assert.deepEqual(r.map(x=>x.state),['review-collision','review-collision']);
  assert.throws(()=>run({schedule:{...schedule,endDate:'2026-02-28'},exceptions:[ex('2026-02-28T09:00','move','2026-03-01T09:00')]}),/exception/);
});
test('timezone/version change preserves original logical identity; old evidence rejected',()=>{
  const b=base(),ctx={...context,version:2};const r=run({schedule:{...schedule,version:2,zone:'UTC'}},ctx)[0];assert.equal(r.occurrenceId,b.occurrenceId);assert.notEqual(r.dueAt,b.dueAt);
  assert.throws(()=>run({schedule:{...schedule,version:2},exceptions:[ex(b.originalLocal,'cancel',null)]},ctx),/scope/);
});
test('availability never inferred; competing slot, unknown and mismatched evidence review',()=>{
  const b=base();assert.equal(b.state,'review-availability');assert.equal(run({availability:[evidence(b,'available') ]})[0].state,'proposal');
  assert.equal(run({availability:[evidence(b,'conflict') ]})[0].state,'review-conflict');
  assert.equal(run({availability:[evidence(b,'unknown') ]})[0].state,'review-availability');
  assert.equal(run({availability:[{...evidence(b,'available'),dueAt:b.dueAt+1}]})[0].state,'review-availability');
});
test('bounded catch-up and pause never create bookings; proposal always rechecked',()=>{
  const b=base();assert.equal(run({window:window(undefined,undefined,b.dueAt),availability:[evidence(b,'available')]})[0].state,'review-catch-up');
  assert.equal(run({schedule:{...schedule,paused:true}})[0].state,'paused');assert.equal(b.requiresCanonicalRecheck,true);
});
test('recorded replay suppressed; uncertain or changed effective target reconciled',()=>{
  const b=base(),w=window(undefined,undefined,b.dueAt);const receipt=evidence(b,'recorded');
  assert.equal(run({window:w,receipts:[receipt,{...receipt}]})[0].state,'recorded');
  assert.equal(run({window:w,receipts:[evidence(b,'uncertain')]})[0].state,'reconcile');
  assert.equal(run({window:w,receipts:[receipt],exceptions:[ex(b.originalLocal,'move','2026-03-02T09:00')]})[0].state,'reconcile');
  assert.throws(()=>run({receipts:[receipt]}),/receipt/);
  assert.throws(()=>run({window:w,receipts:[receipt,{...receipt,state:'uncertain'}]}),/changed-evidence/);
});
for(const [name,patch] of [['invalid zone',{zone:'bogus'}],['fixed offset',{zone:'Etc/GMT-10'}],['NaN interval',{interval:NaN}],['overflow count',{count:9999}],['impossible date',{anchor:'2026-02-30'}],['foreign tenant',{company:'other'}],['bad time',{at:'24:00'}],['invalid frequency',{frequency:'hourly'}]])test(name,()=>assert.throws(()=>run({schedule:{...schedule,...patch}})));
test('window bound, foreign exception, sparse list and getter rejected',()=>{
  assert.throws(()=>run({window:window('2026-01-01','2026-04-01')}),/window/);
  assert.throws(()=>run({exceptions:[{...ex('2026-02-28T09:00','cancel',null),company:'other'}]}),/scope/);
  assert.throws(()=>run({exceptions:new Array(1)}),/array/);
  let called=false;const s={...schedule};Object.defineProperty(s,'zone',{get(){called=true;return 'UTC';}});assert.throws(()=>run({schedule:s}),/shape/);assert.equal(called,false);
});
test('deterministic bounded benchmark; no mutation, no effects',t=>{
  const input=fixture(),before=JSON.stringify(input),expected=run();const start=performance.now();
  for(let i=0;i<1000;i++)assert.deepEqual(planRecurrence(context,input,seam),expected);
  t.diagnostic(`1000 evaluations: ${(performance.now()-start).toFixed(2)} ms`);assert.equal(JSON.stringify(input),before);
});
