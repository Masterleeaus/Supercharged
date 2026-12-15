import test from 'node:test';
import assert from 'node:assert/strict';
import { createScheduler } from '../../server/workforce/runtime/scheduler.ts';
import { createOverdueCompanyPage, scheduleOverdueSweep, OVERDUE_SWEEP_JOB_ID, OVERDUE_SWEEP_OWNER, OVERDUE_SWEEP_INTERVAL_MS, OVERDUE_SWEEP_PAGE_SIZE } from '../../server/workforce/smart-tasks/overdue-sweep.ts';

const id=n=>'00000000-0000-4000-8000-'+n.toString(16).padStart(12,'0');
const A=id(1),B=id(2),C=id(3);
const outcome=status=>({status,watermark:null,processed:0});
function harness(ids=[A,B,C]) {
  let enabled=true, clock=1000;
  const reports=[],calls=[],pages=[];
  const scheduler=createScheduler({now:()=>clock,retry:{baseMs:1000,maxMs:60000,maxAttempts:3}});
  const options={schedule:scheduler.schedule,now:()=>clock,enabled:()=>enabled,
    async page(after,limit){pages.push([after,limit]);return ids.filter(x=>after===null||x>after).slice(0,limit);},
    async tick(co){calls.push(co);return outcome('advanced');},
    report:r=>reports.push(r)};
  return {scheduler,options,reports,calls,pages,enable:v=>{enabled=v;},advance:()=>{clock+=OVERDUE_SWEEP_INTERVAL_MS;}};
}
test('existing scheduler runs one bounded page per interval without a second timer',async()=>{
 const h=harness(Array.from({length:OVERDUE_SWEEP_PAGE_SIZE+2},(_,i)=>id(i+1)));
 scheduleOverdueSweep(h.options);
 assert.deepEqual(h.scheduler.list(OVERDUE_SWEEP_OWNER).map(x=>[x.id,x.kind,x.intervalMs]),[[OVERDUE_SWEEP_JOB_ID,'recurring',OVERDUE_SWEEP_INTERVAL_MS]]);
 await h.scheduler.tick();
 assert.equal(h.calls.length,OVERDUE_SWEEP_PAGE_SIZE);
 assert.deepEqual(h.reports[0],{status:'complete',visited:64,inactive:0,current:0,advanced:64,blocked:0,changed:0,failed:0});
 await h.scheduler.tick();assert.equal(h.calls.length,64);
 h.advance();await h.scheduler.tick();
 assert.deepEqual(h.pages[1],[id(64),64]);assert.equal(h.reports[1].visited,2);
 h.advance();await h.scheduler.tick();assert.deepEqual(h.pages[2],[null,64]);
});
test('disabled sweep performs no read or dispatch; live switch stops between companies',async()=>{
 const h=harness();
 h.enable(false);const sweep=scheduleOverdueSweep(h.options);
 assert.equal((await sweep.runNow()).status,'disabled');assert.deepEqual(h.pages,[]);
 h.enable(true);
 h.options.tick=async co=>{h.calls.push(co);h.enable(false);return outcome('advanced');};
 const stopped=await sweep.runNow();
 assert.equal(stopped.status,'disabled');assert.equal(stopped.visited,1);assert.deepEqual(h.calls,[A]);
 h.enable(true);h.options.tick=async co=>{h.calls.push(co);return outcome('inactive');};
 assert.equal((await sweep.runNow()).inactive,2);
 assert.deepEqual(h.calls,[A,B,C]);assert.deepEqual(h.pages[1],[A,64]);
});
test('tenant errors and blocked claims are isolated without logging raw errors',async()=>{
 const h=harness();
 h.options.tick=async co=>{h.calls.push(co);if(co===A)throw Error('secret token or connection string');return outcome(co===B?'blocked':'current');};
 const result=await scheduleOverdueSweep(h.options).runNow();
 assert.equal(result.failed,1);assert.equal(result.blocked,1);assert.equal(result.current,1);
 assert.deepEqual(h.calls,[A,B,C]);assert.deepEqual(h.reports,[result]);
 assert.doesNotMatch(JSON.stringify(h.reports),/secret|connection string|00000000/);
});
test('malformed, unsorted and foreign-page data stop the entire page before dispatch',async()=>{
 for(const ids of [[B,A],[A,A],['invalid'],Array(65).fill(A)]){
  const h=harness();h.options.page=async()=>ids;
  assert.equal((await scheduleOverdueSweep(h.options).runNow()).status,'source_failed');
  assert.deepEqual(h.calls,[]);
 }
 const h=harness();let first=true;
 h.options.page=async()=>{if(first){first=false;throw Error('connection secret');}return[A];};
 const sweep=scheduleOverdueSweep(h.options);
 assert.equal((await sweep.runNow()).status,'source_failed');
 assert.equal((await sweep.runNow()).advanced,1);
 assert.doesNotMatch(JSON.stringify(h.reports),/connection secret/);
});
test('concurrent sweep calls do not dispatch the same page twice',async()=>{
 const h=harness();let release;
 h.options.page=async()=>new Promise(resolve=>{release=resolve;});
 const sweep=scheduleOverdueSweep(h.options),first=sweep.runNow();
 assert.equal((await sweep.runNow()).status,'busy');
 release([A]);assert.equal((await first).advanced,1);assert.deepEqual(h.calls,[A]);
});
test('company registry query is bounded, parameterized and validates every returned ID',async()=>{
 const calls=[];let rows=[{company_id:B},{company_id:C}];
 const page=createOverdueCompanyPage({async query(sql,values){calls.push({sql,values});return{rows,rowCount:rows.length};}});
 assert.deepEqual(await page(A,2),[B,C]);
 assert.match(calls[0].sql,/FROM public\.companies WHERE \(\$1::uuid IS NULL OR id>\$1::uuid\) ORDER BY id LIMIT \$2/);
 assert.deepEqual(calls[0].values,[A,2]);
 await assert.rejects(page(A,65),/page_invalid/);
 await assert.rejects(page('bad',2),/page_invalid/);
 rows=[{company_id:A}];await assert.rejects(page(A,2),/page_invalid/);
 rows=[{company_id:B},{company_id:C}];await assert.rejects(page(A,1),/page_invalid/);
});
test('missing live gate and invalid clock refuse registration',()=>{
 const h=harness();
 assert.throws(()=>scheduleOverdueSweep({...h.options,enabled:undefined}),/dependencies_required/);
 assert.throws(()=>scheduleOverdueSweep({...h.options,now:()=>NaN}),/clock_invalid/);
 assert.equal(h.scheduler.list(OVERDUE_SWEEP_OWNER).length,0);
});

test('throwing rollout switch fails closed without leaking dependency error',async()=>{
 const h=harness();h.options.enabled=()=>{throw Error('secret gate failure');};
 const result=await scheduleOverdueSweep(h.options).runNow();
 assert.equal(result.status,'disabled');assert.deepEqual(h.pages,[]);assert.deepEqual(h.calls,[]);
 assert.doesNotMatch(JSON.stringify(h.reports),/secret/);
});

test('reporter failure is redacted and cannot leave the sweep busy',async()=>{
 const h=harness();
 h.options.report=()=>{throw Error('private reporter error');};
 const sweep=scheduleOverdueSweep(h.options);
 await assert.rejects(sweep.runNow(),{message:'overdue_sweep_report_failed'});
 h.options.report=r=>h.reports.push(r);
 assert.equal((await sweep.runNow()).status,'complete');
 assert.equal(h.calls.length,6);
 assert.doesNotMatch(JSON.stringify(h.reports),/private reporter error/);
});
