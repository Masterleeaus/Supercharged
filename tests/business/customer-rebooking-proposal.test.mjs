import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {requestCustomerRebookingProposal,REBOOKING_ACTION,REBOOKING_BODY,REVIEW_INVITATION_ACTION} from '../../server/modules/business/customer-outreach-proposal.mjs';

const co='11111111-1111-4111-8111-111111111111',customer='22222222-2222-4222-8222-222222222222',jobId='33333333-3333-4333-8333-333333333333',visitId='44444444-4444-4444-8444-444444444444',serviceId='55555555-5555-4555-8555-555555555555';
const at=new Date('2026-12-16T04:00:00Z'),completedAt=new Date('2026-10-15T01:00:00Z');
const email='customer@example.com',input={email,confirmedContact:true,confirmedNoContactHold:true,serviceId,inactiveDays:60},actor='manager-1';
const job={companyId:co,clientId:customer,id:jobId,status:'completed',completedAt,transactionTime:at};
const visit={companyId:co,workOrderId:jobId,id:visitId,status:'completed',completedAt,techNotes:'Internal evidence'};
const snapshot={companyId:co,clientId:customer,assessedAt:at,serviceId,jobId,serviceName:'Cleaning',completedAt,openJob:false,activeBooking:false,unboundBooking:false};
function world(options={}){
 const calls={gate:[],blocks:[],approvals:[]},stored=[];
 const db={async query(sql,args){
  if(sql.includes('pg_advisory_xact_lock')){assert.deepEqual(args,[co+':customer-review:'+customer]);return {rows:[]};}
  if(sql.startsWith('WITH customer AS')){assert.deepEqual(args,[co,customer]);return {rows:options.snapshot??[snapshot]};}
  if(sql.includes('FROM work_orders')){assert.deepEqual(args,[co,customer,jobId]);return {rows:options.jobs??[job]};}
  if(sql.includes('FROM visits WHERE'))return {rows:options.visits??[visit]};
  if(sql.includes('FROM job_signoffs')||sql.includes('FROM visit_checklist_items'))return {rows:[]};
  if(sql.includes('business_customer_outreach_hold')){assert.equal(args[0],co);assert.equal(args[2],customer);return {rows:options.holdRows??[{hold:false}]};}
  if(sql.includes('FROM public.clients')&&sql.includes('FOR UPDATE'))return {rows:[{id:customer,companyId:co,email}]};
  if(sql.includes('lower(btrim(email))'))return {rows:options.matches??[{id:customer}]};
  if(sql.includes("params->>'effectKey'")){
   assert.deepEqual(args,[co,REBOOKING_ACTION,createHash('sha256').update(JSON.stringify(['customer.rebooking_followup.v1',co,customer,serviceId,jobId])).digest('hex')]);
   return {rows:stored};
  }
  if(sql.includes('SELECT EXISTS')){
   assert.deepEqual(args,[co,[REVIEW_INVITATION_ACTION,REBOOKING_ACTION],customer]);
   return {rows:[{recent:options.recent??false}]};
  }
  assert.fail('unexpected query '+sql);
 }};
 const deps={gate:{async check(request){calls.gate.push(request);return options.decision??{allowed:true};},async recordBlock(request,reason){calls.blocks.push({request,reason});}},
  async requestApproval(request){calls.approvals.push(request);stored.push({id:'approval-1',status:'pending',params:request.params});return {status:'pending',approval:{id:'approval-1'}};}};
 return {calls,stored,run:(body=input,who=actor)=>requestCustomerRebookingProposal(db,co,customer,jobId,who,body,deps)};
}
test('due canonical service creates a neutral proposal, not a send',async()=>{
 const w=world();const first=await w.run();
 assert.deepEqual(first,{companyId:co,clientId:customer,jobId,serviceId,approvalId:'approval-1',approvalStatus:'pending',replayed:false,sendAuthorized:false});
 const req=w.calls.approvals[0];assert.equal(req.action,REBOOKING_ACTION);assert.equal(req.params.body,REBOOKING_BODY);
 assert.equal(req.params.verifiedCompletionAt,completedAt.toISOString());assert.equal(req.params.serviceId,serviceId);
 assert.equal(req.context.proposalOnly,true);assert.doesNotMatch(JSON.stringify(req),/customer@example\.com|Internal evidence/);
});
test('retry and changed lapse threshold share the same completed-service cycle',async()=>{
 const w=world();await w.run();assert.equal((await w.run({...input,inactiveDays:30},'manager-2')).replayed,true);
 assert.equal(w.calls.approvals.length,1);
});
test('existing bookings, open jobs, uncertain identity, newer job or changed completion prevent proposal',async()=>{
 for(const changes of [{activeBooking:true},{openJob:true},{unboundBooking:true},{jobId:visitId},{completedAt:new Date('2026-10-14T00:00:00Z')}]){
  const w=world({snapshot:[{...snapshot,...changes}]});await assert.rejects(w.run(),/opportunity changed/);assert.equal(w.calls.approvals.length,0);
 }
 const w=world();await assert.rejects(w.run({...input,inactiveDays:90}),/opportunity changed/);
});
test('missing or unverified completion cannot create an approval',async()=>{
 const absent=world({jobs:[]});assert.equal(await absent.run(),null);
 for(const opts of [{jobs:[{...job,status:'in_progress'}]},{visits:[{...visit,techNotes:null}]}]){
  const w=world(opts);await assert.rejects(w.run());assert.equal(w.calls.approvals.length,0);
 }
});
test('persistent complaint, unknown hold and missing hold fail closed before gate',async()=>{
 for(const holdRows of [[{hold:true}],[{hold:null}],[]]){
  const w=world({holdRows});await assert.rejects(w.run(),/hold requires reconciliation/);assert.equal(w.calls.gate.length,0);assert.equal(w.calls.approvals.length,0);
 }
});
test('shared cross-workflow frequency, ambiguous contact and consent block proposal',async()=>{
 const recent=world({recent:true});await assert.rejects(recent.run(),/Recent customer outreach/);
 const ambiguous=world({matches:[{id:customer},{id:co}]});await assert.rejects(ambiguous.run(),/ambiguous/);
 for(const reason of ['no_consent','suppressed','quiet_hours','gate_error']){
  const w=world({decision:{allowed:false,reason}});await assert.rejects(w.run(),/not currently eligible/);
  assert.equal(w.calls.approvals.length,0);assert.equal(w.calls.blocks[0].reason,reason);
 }
});
test('cannot recover a proposal with changed canonical contact or completion evidence',async()=>{
 const w=world();await w.run();w.stored[0].params.verifiedCompletionAt='changed';
 await assert.rejects(w.run(),/requires reconciliation/);assert.equal(w.calls.approvals.length,1);
});
