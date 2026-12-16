import test from 'node:test';
import assert from 'node:assert/strict';
import {changeJobVisit} from '../../server/modules/business/job-visit-store.mjs';
import {businessHandler} from '../../server/modules/business/business-http.mjs';
const uuid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const co=uuid(1),jobId=uuid(2),visitId=uuid(3),actor=uuid(4);
const now=new Date('2026-12-16T00:00:00Z');
async function invoke({note='Done',persisted='Done',status='completed',parent='completed',role='owner',missing=false}={}){
 const calls=[];
 const visit={id:visitId,companyId:co,workOrderId:jobId,status,assignedUserId:actor,techNotes:persisted,arrivedAt:now,completedAt:status==='completed'?now:null};
 const db={async query(sql,args){
  calls.push({sql,args});
  if(sql.includes('business_actor_role'))return {rows:[{role}]};
  if(sql.includes('FROM work_orders'))return {rows:[{id:jobId,companyId:co,status:parent,transactionTime:now}]};
  if(sql.includes('FROM visits'))return {rows:missing?[]:[visit]};
  if(sql.startsWith('UPDATE visits'))return {rows:[{...visit,status:args[3],techNotes:args[6],completedAt:args[5]}]};
  if(sql.includes('business_append_audit'))return {rows:[]};
  throw Error('Unexpected query');
 }};
 const res={code:0,body:null,status(n){this.code=n;return this;},json(b){this.body=b;return this;}};
 const handler=businessHandler({transact:async(company,fn)=>{assert.equal(company,co);return fn(db);},parse:()=>({}),run:(c,company)=>changeJobVisit(c,company,jobId,visitId,'completed',note),action:'business.visit.transition',resource:data=>data.id});
 await handler({user:{id:actor,companyId:co}},res);
 return {res,calls,updates:calls.filter(x=>x.sql.startsWith('UPDATE')),audits:calls.filter(x=>x.sql.includes('business_append_audit'))};
}
test('changed explicit completion evidence is a safe conflict, not successful replay',async()=>{
 for(const persisted of ['Done',null]){
  const x=await invoke({note:'Different',persisted});
  assert.equal(x.res.code,409);
  assert.equal(x.res.body.code,'COMPLETION_EVIDENCE_CONFLICT');
  assert.equal(x.updates.length,0);assert.equal(x.audits.length,0);
  assert.equal(x.calls.length,3);
  assert.deepEqual(x.calls[2].args,[co,jobId,visitId]);assert.match(x.calls[2].sql,/FOR UPDATE/);
 }
});
test('exact, normalized and note-omitted retries preserve the original receipt',async()=>{
 for(const note of ['Done',' Done ',null]){
  const x=await invoke({note});
  assert.equal(x.res.code,200);assert.equal(x.res.body.data.techNotes,'Done');
  assert.equal(x.updates.length,0);assert.equal(x.audits.length,0);
 }
});
test('fresh completion still stores evidence and writes one audit',async()=>{
 const x=await invoke({note:'New',persisted:null,status:'in_progress',parent:'in_progress'});
 assert.equal(x.res.code,200);assert.equal(x.res.body.data.techNotes,'New');assert.equal(x.updates.length,1);assert.equal(x.audits.length,1);
 assert.deepEqual(x.updates[0].args.slice(0,4),[co,jobId,visitId,'completed']);
});
test('denied role and missing scoped visit never mutate or audit',async()=>{
 for(const [options,status] of [[{role:'member'},403],[{missing:true},404]]){
  const x=await invoke(options);assert.equal(x.res.code,status);assert.equal(x.updates.length,0);assert.equal(x.audits.length,0);
 }
});
