import test from 'node:test';
import assert from 'node:assert/strict';
import {completeOfflineVisit,listOfflineVisits,readOfflineVisit} from '../../server/modules/business/offline-visit-completion.mjs';
import {businessHandler} from '../../server/modules/business/business-http.mjs';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const co=id(1),job=id(2),visit=id(3),staff=id(4),actor=id(5),other=id(6);
const now=new Date('2026-12-16T00:00:00Z');
const revision='1797379200.000000';
const input={assignedUserId:staff,revision,note:'Work complete'};
function setup(patch={},role='owner'){
 let current={id:visit,companyId:co,jobId:job,assignedUserId:staff,status:'in_progress',jobStatus:'in_progress',title:'Clean',revision,completedAt:null,completionNote:null,...patch};
 const calls=[];
 const db={async query(sql,args){
  calls.push({sql,args});
  if(sql.includes('business_actor_role'))return {rows:[{role}]};
  if(sql.includes('business_staff_is_active')&&sql.includes('AS active'))return {rows:[{active:current.active!==false}]};
  if(sql.includes('business_append_audit'))return {rows:[]};
  if(sql.startsWith('UPDATE visits')){current={...current,status:'completed',completedAt:now,completionNote:args[6]};return {rows:[{...current,workOrderId:job,techNotes:current.completionNote}]};}
  if(sql.includes('FROM visits v JOIN work_orders'))return {rows:current.missing?[]:[{...current}]};
  if(sql.includes('FROM work_orders'))return {rows:[{id:job,companyId:co,status:current.jobStatus,transactionTime:now}]};
  if(sql.includes('FROM visits'))return {rows:[{...current,workOrderId:job,techNotes:current.completionNote,arrivedAt:now}]};
  throw Error('Unexpected query');
 }};
 const invoke=async(body=input)=>{
  const res={code:0,body:null,status(n){this.code=n;return this;},json(value){this.body=value;return this;}};
  await businessHandler({transact:async(company,fn)=>{assert.equal(company,co);return fn(db);},parse:()=>body,
   run:(c,company,data)=>completeOfflineVisit(c,company,job,visit,data),
   action:'business.visit.transition',resource:data=>data.visit.id,shouldAudit:data=>data.outcome==='committed'})({user:{id:actor,companyId:co}},res);
  return res;
 };
 return {db,calls,invoke,updates:()=>calls.filter(x=>x.sql.startsWith('UPDATE visits')),audits:()=>calls.filter(x=>x.sql.includes('business_append_audit'))};
}
test('fresh scoped assignment and revision delegate to existing completion writer and one audit',async()=>{
 const s=setup(),r=await s.invoke();
 assert.equal(r.code,200);assert.equal(r.body.data.outcome,'committed');assert.equal(r.body.data.visit.completionNote,input.note);
 assert.equal(s.updates().length,1);assert.equal(s.audits().length,1);
 assert.match(s.calls[1].sql,/FOR UPDATE/);assert.match(s.calls[2].sql,/FOR UPDATE OF v/);
 assert.deepEqual(s.calls[2].args,[co,job,visit]);
});
test('lost response replay verifies existing outcome without another effect or audit',async()=>{
 const s=setup({status:'completed',completedAt:now,completionNote:input.note,revision:'1797379201.000000',jobStatus:'completed'});
 const r=await s.invoke();assert.equal(r.code,200);assert.equal(r.body.data.outcome,'already-recorded');
 assert.equal(s.updates().length,0);assert.equal(s.audits().length,0);
});
test('stale assignment, revised visit, revoked staff and different completion are conflicts',async()=>{
 for(const patch of [{assignedUserId:other},{revision:'1797379201.000000'},{active:false},{jobStatus:'cancelled'},{status:'completed',completionNote:'Other',completedAt:now}]){
  const s=setup(patch),r=await s.invoke();assert.equal(r.code,409);assert.equal(s.updates().length,0);assert.equal(s.audits().length,0);
 }
});
test('authorization and missing visit prevent mutation',async()=>{
 for(const [s,code] of [[setup({},'member'),403],[setup({missing:true}),404]]){assert.equal((await s.invoke()).code,code);assert.equal(s.updates().length,0);assert.equal(s.audits().length,0);}
 const s=setup();assert.equal((await s.invoke({...input,revision:'invalid'})).code,400);assert.equal(s.updates().length,0);
});
test('offline reads are bounded, tenant-predicated and never write',async()=>{
 const s=setup();await listOfflineVisits(s.db,co);await readOfflineVisit(s.db,co,job,visit);
 assert.match(s.calls[0].sql,/v.company_id=\$1.*LIMIT 100/);assert.deepEqual(s.calls[0].args,[co]);
 assert.deepEqual(s.calls[1].args,[co,job,visit]);assert.equal(s.updates().length,0);
});
