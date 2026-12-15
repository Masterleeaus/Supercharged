import test from 'node:test';
import assert from 'node:assert/strict';
import { createOverdueRollout, createOverdueTimezoneResolver } from '../../server/workforce/smart-tasks/overdue-rollout.ts';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const request={companyId:A,ownerUserId:'owner'};
test('rollout is default off, exact company opt-in and limited to the two internal actions',async()=>{
 const env={},gate=createOverdueRollout(env);
 assert.equal(gate.enabled(),false);assert.equal(await gate.authorize(request),false);
 env.SMART_TASK_OVERDUE_ENABLED='true';env.SMART_TASK_OVERDUE_COMPANY_IDS=A;
 assert.equal(gate.enabled(),true);assert.equal(await gate.authorize(request),true);
 for(const action of ['invoices.overdue_summary','staff_tasks.create'])assert.equal(await gate.authorize({...request,action}),true);
 for(const action of ['messages.send','invoices.prepare','staff_tasks.delete',''])assert.equal(await gate.authorize({...request,action}),false);
 assert.equal(await gate.authorize({...request,companyId:B}),false);
 assert.equal(await gate.authorize({...request,ownerUserId:''}),false);
 env.SMART_TASK_OVERDUE_COMPANY_IDS=A+','+B;assert.equal(await gate.authorize({...request,companyId:B}),true);
 env.SMART_TASK_OVERDUE_ENABLED='false';assert.equal(gate.enabled(),false);assert.equal(await gate.authorize(request),false);
});
test('malformed or wildcard allowlists deny everyone, not just the invalid entry',async()=>{
 const env={SMART_TASK_OVERDUE_ENABLED:'true'},gate=createOverdueRollout(env);
 for(const raw of ['', '*', A+',*',A+',',A+','+A,A+',not-a-company',Array(1001).fill(A).join(',')]){
  env.SMART_TASK_OVERDUE_COMPANY_IDS=raw;assert.equal(gate.enabled(),false);assert.equal(await gate.authorize(request),false);
 }
 env.SMART_TASK_OVERDUE_COMPANY_IDS=A;env.SMART_TASK_OVERDUE_ENABLED='1';
 assert.equal(gate.enabled(),false);
});
test('timezone reads only the pinned company calendar, refusing missing or conflicting zones',async()=>{
 const calls=[];let rows=[{timezone:'Australia/Melbourne'}];
 const pool={async connect(){return {async query(sql,args){calls.push({sql,args});return {rows:sql.startsWith('SELECT DISTINCT')?rows:[]};},release(){}};}};
 const resolve=createOverdueTimezoneResolver(pool);
 assert.equal(await resolve(A),'Australia/Melbourne');
 assert.ok(calls.some(x=>x.sql==='SET LOCAL ROLE "desk_app"'));
 assert.ok(calls.some(x=>x.sql.includes('set_config')&&x.args[1]===A));
 assert.deepEqual(calls.find(x=>x.sql.startsWith('SELECT DISTINCT')).args,[A]);
 for(const bad of [[],[{timezone:'UTC'},{timezone:'Australia/Melbourne'}],[{timezone:'Invalid/Zone'}]]){
  rows=bad;await assert.rejects(resolve(A));
 }
});
