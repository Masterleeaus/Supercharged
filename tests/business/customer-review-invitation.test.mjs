import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {requestCustomerReviewInvitation,REVIEW_INVITATION_ACTION,REVIEW_INVITATION_BODY} from '../../server/modules/business/customer-review-invitation.mjs';

const co='11111111-1111-4111-8111-111111111111',customer='22222222-2222-4222-8222-222222222222',jobId='33333333-3333-4333-8333-333333333333',visitId='44444444-4444-4444-8444-444444444444';
const at=new Date('2026-12-16T04:00:00Z'),completedAt=new Date('2026-12-15T01:00:00Z');
const email='customer@example.com',input={email,confirmedContact:true,confirmedNoContactHold:true};
const actor='manager-1';
const job={companyId:co,clientId:customer,id:jobId,status:'completed',completedAt,transactionTime:at};
const visit={companyId:co,workOrderId:jobId,id:visitId,status:'completed',completedAt,techNotes:'Internal completion evidence'};
function world(options={}){
 const calls={queries:[],gate:[],blocks:[],approvals:[]},stored=[];
 const db={async query(sql,args){
  calls.queries.push({sql,args});
  if(sql.includes('pg_advisory_xact_lock')){assert.deepEqual(args,[co+':customer-review:'+customer]);return {rows:[]};}
  if(sql.includes('FROM work_orders')){assert.deepEqual(args,[co,customer,jobId]);return {rows:options.jobs??[job]};}
  if(sql.includes('FROM visits WHERE'))return {rows:options.visits??[visit]};
  if(sql.includes('FROM job_signoffs')||sql.includes('FROM visit_checklist_items'))return {rows:[]};
  if(sql.includes('business_customer_outreach_hold')){assert.equal(args[0],co);assert.equal(args[2],customer);return {rows:[{hold:options.hold??false}]};}
  if(sql.includes('FROM public.clients')&&sql.includes('FOR UPDATE')){
   assert.deepEqual(args,[co,customer]);return {rows:options.clients??[{id:customer,companyId:co,email}]};
  }
  if(sql.includes('lower(btrim(email))')){assert.deepEqual(args,[co,email]);return {rows:options.matches??[{id:customer}]};}
  if(sql.includes("params->>'effectKey'")){
   assert.equal(args[0],co);assert.equal(args[1],REVIEW_INVITATION_ACTION);assert.equal(args[2],createHash('sha256').update(JSON.stringify(['customer.review_invitation.v1',co,jobId])).digest('hex'));
   return {rows:options.previous??stored};
  }
  if(sql.includes('SELECT EXISTS')){
   assert.deepEqual(args,[co,[REVIEW_INVITATION_ACTION,'customer.rebooking_followup'],customer]);
   return {rows:[{recent:options.recent??false}]};
  }
  assert.fail('unexpected query');
 }};
 const deps={gate:{async check(request){calls.gate.push(request);return options.decision??{allowed:true};},async recordBlock(request,reason){calls.blocks.push({request,reason});}},
  async requestApproval(request){calls.approvals.push(request);const status=options.status??'pending';stored.push({id:'approval-1',status,params:request.params});return {status,approval:{id:'approval-1'}};}};
 return {calls,stored,run:(body=input,who=actor)=>requestCustomerReviewInvitation(db,co,customer,jobId,who,body,deps)};
}
test('verified completed job creates one exact neutral approval proposal and replay never creates a second',async()=>{
 const w=world();
 const first=await w.run();
 assert.deepEqual(first,{companyId:co,clientId:customer,jobId,approvalId:'approval-1',approvalStatus:'pending',replayed:false,sendAuthorized:false});
 const again=await w.run(input,'manager-2');
 assert.equal(again.replayed,true);assert.equal(again.approvalId,first.approvalId);
 assert.equal(w.calls.approvals.length,1);
 const request=w.calls.approvals[0];
 assert.equal(request.requestedBy,actor);
 assert.equal(request.params.clientId,customer);assert.equal(request.params.jobId,jobId);
 assert.equal(request.params.body,REVIEW_INVITATION_BODY);
 assert.match(request.params.body,/whether positive or negative/);
 assert.equal(request.params.contactHash,createHash('sha256').update(JSON.stringify(['email',email])).digest('hex'));
 assert.equal(request.context.proposalOnly,true);
 assert.doesNotMatch(JSON.stringify(request),/customer@example\.com|Internal completion evidence/);
 assert.equal(w.calls.gate[0].surface,'marketing');
});
test('missing, partial, foreign or unverified completion never reaches approval',async()=>{
 const missing=world({jobs:[]});assert.equal(await missing.run(),null);
 for(const options of [{jobs:[{...job,status:'in_progress'}]},{visits:[{...visit,techNotes:null}]},{jobs:[{...job,clientId:co}]}]){
  const w=world(options);await assert.rejects(w.run());assert.equal(w.calls.approvals.length,0);
 }
});
test('contact confirmation and unique canonical handle required, never use submitted address as authority',async()=>{
 for(const body of [{...input,confirmedContact:false},{...input,confirmedNoContactHold:false},{...input,email:'other@example.com'}]){
  const w=world();await assert.rejects(w.run(body));assert.equal(w.calls.approvals.length,0);
 }
 for(const options of [{matches:[{id:customer},{id:co}]},{clients:[{id:customer,companyId:co,email:null}]},{clients:[{id:customer,companyId:jobId,email}]}]){
  const w=world(options);await assert.rejects(w.run());assert.equal(w.calls.gate.length,0);
 }
});
test('consent, suppression, quiet hours and frequency hold prevent proposal creation',async()=>{
 for(const reason of ['no_consent','suppressed','quiet_hours','gate_error']){
  const w=world({decision:{allowed:false,reason}});await assert.rejects(w.run(),/not currently eligible/);
  assert.equal(w.calls.approvals.length,0);assert.equal(w.calls.blocks[0].reason,reason);
 }
 const recent=world({recent:true});await assert.rejects(recent.run(),/Recent customer outreach proposal/);
 assert.equal(recent.calls.approvals.length,0);
});
test('policy auto-approval is not delivery or send authority; changed request evidence fails closed',async()=>{
 const w=world({status:'approved'});assert.equal((await w.run()).sendAuthorized,false);
 w.stored[0].params.contactHash='bad';await assert.rejects(w.run(),/requires reconciliation/);
 assert.equal(w.calls.approvals.length,1);
});


test('production persistence reads share a pinned tenant connection', async () => {
  const {createPostgresConsentPersistence}=await import('../../server/modules/comms/consent-store-postgres.ts');
  const {createPostgresSuppressionPersistence}=await import('../../server/modules/comms/suppression-postgres.ts');
  const {createCompanySettingsStore}=await import('../../server/modules/settings/company-settings.ts');
  const co='11111111-1111-4111-8111-111111111111';
  const queries=[];
  const pool={connect:async()=>{throw Error('nested pool checkout');}};
  const run=async(companyId,work)=>{assert.equal(companyId,co);return work({query:async(sql,params)=>{assert.equal(params[0],co);queries.push(sql);return {rows:[]};}});};
  assert.deepEqual(await createPostgresConsentPersistence({pool,run}).load(co,'email','test@example.com'),[]);
  assert.deepEqual(await createPostgresSuppressionPersistence({pool,run}).load(co),{suppressions:[],softBounces:[]});
  assert.deepEqual(await createCompanySettingsStore({pool,run}).getQuietHours(co),{ok:true,settings:null});
  assert.equal(queries.length,4);
});


test('a persisted unresolved complaint refuses review even with staff attestation',async()=>{
 const w=world({hold:true});await assert.rejects(w.run(),/hold requires reconciliation/);
 assert.equal(w.calls.gate.length,0);assert.equal(w.calls.approvals.length,0);
});
