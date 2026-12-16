import test from 'node:test';
import assert from 'node:assert/strict';
import { transitionIntakeLead, parseLeadProgression, requireLeadManager } from '../../server/connectors/leads/lead-progression.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const co=id(1), lead=id(2), actor='admin1';
const command=(overrides={})=>({operationId:id(3),expectedRevision:0,target:'qualified',reason:'Verified enquiry with customer',...overrides});
function db({role='owner',tenant=co,state='discovered',revision=0,missing=false}={}){
 const receipts=new Map();const calls=[];const row={state,revision};
 return {row,calls,receipts,async query(sql,args){
  calls.push(sql);
  if(sql.includes('business_actor_role'))return {rows:[{tenant,role}]};
  if(sql.includes('pg_advisory_xact_lock'))return {rows:[]};
  assert.equal(args[0],co);
  if(sql.includes('FOR UPDATE')){assert.equal(args[1],lead);return {rows:missing?[]:[{...row}]};}
  if(sql.startsWith('SELECT lead_id'))return {rows:receipts.has(args[1])?[receipts.get(args[1])]:[]};
  if(sql.startsWith('UPDATE')){assert.deepEqual(args.slice(1),[lead,args[2],row.revision,row.state]);row.state=args[2];row.revision++;return {rows:[{...row}]};}
  if(sql.startsWith('INSERT')){receipts.set(args[1],{leadId:args[2],digest:args[4],fromState:args[5],state:args[6],revision:args[7]});return {rows:[{operationId:args[1]}]};}
  assert.fail(sql);
 }};
}
const run=(d,c=command(),a=actor)=>transitionIntakeLead(d,co,a,lead,c);
const rejects=(p,code)=>assert.rejects(p,e=>e.code===code);
test('qualification and receipt use one native record and revision',async()=>{const d=db();assert.deepEqual(await run(d),{companyId:co,leadId:lead,state:'qualified',revision:1,replayed:false});assert.equal(d.receipts.size,1);assert.equal(d.row.state,'qualified');});
test('exact replay returns original receipt without a second update',async()=>{const d=db();await run(d);assert.equal((await run(d)).replayed,true);assert.equal(d.row.revision,1);assert.equal(d.calls.filter(s=>s.startsWith('UPDATE')).length,1);});
test('changed evidence and actor cannot reuse operation identity',async()=>{const d=db();await run(d);await rejects(run(d,command({reason:'Different'})),'operation_conflict');await rejects(run(d,command(),'admin2'),'operation_conflict');});
test('stale revision cannot overwrite a newer decision',async()=>{const d=db();await run(d);await rejects(run(d,command({operationId:id(4),target:'decline'})),'stale_revision');});
test('terminal decision does not regress',async()=>{const d=db();await run(d,command({target:'decline'}));await rejects(run(d,command({operationId:id(4),expectedRevision:1})),'unsupported_transition');});
test('qualified enquiry can be escalated once with recorded evidence',async()=>{const d=db();await run(d);const r=await run(d,command({operationId:id(4),expectedRevision:1,target:'escalation'}));assert.equal(r.revision,2);assert.equal(r.state,'escalation');});
test('tenant and current native role checked before reading or mutating lead',async()=>{for(const opts of [{role:'member'},{tenant:id(9)},{role:null}]){const d=db(opts);await rejects(run(d),'forbidden');assert.equal(d.calls.length,1);}});
test('missing canonical lead fails without receipt',async()=>{const d=db({missing:true});await rejects(run(d),'not_found');assert.equal(d.receipts.size,0);});
test('cannot forge marketing consent, payment or booking states',async()=>{for(const target of ['contact eligible','offer sent','booked','paid conversion','opt-out'])await rejects(run(db(),command({target})),'invalid_transition');});
test('malformed requests and getters rejected before touching DB',async()=>{let calls=0;const c=command();Object.defineProperty(c,'reason',{get(){calls++;return 'x';}});const d=db();await rejects(run(d,c),'invalid_transition');assert.equal(calls,0);assert.equal(d.calls.length,0);for(const i of [null,[],command({expectedRevision:-1}),command({reason:' '}),{...command(),companyId:co}])assert.throws(()=>parseLeadProgression(i),e=>e.code==='invalid_transition');});

test('native owner and admin can use lead read authority; platform role is irrelevant', async()=>{
  for (const role of ['owner','admin']) {const d=db({role}); await requireLeadManager(d,co,actor); assert.equal(d.calls.length,1);}
  for (const role of ['member','superadmin',null]) {const d=db({role}); await rejects(requireLeadManager(d,co,actor),'forbidden');}
});
test('missing actor and foreign tenant are refused by lead read authority', async()=>{
  const d=db();await rejects(requireLeadManager(d,co,''),'forbidden');assert.equal(d.calls.length,0);
  await rejects(requireLeadManager(db({tenant:id(9)}),co,actor),'forbidden');
});
