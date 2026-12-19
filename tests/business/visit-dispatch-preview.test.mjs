import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readVisitDispatchPreview} from '../../server/modules/business/visit-dispatch-preview.mjs';
import {businessHandler} from '../../server/modules/business/business-http.mjs';
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const J='33333333-3333-4333-8333-333333333333', V='44444444-4444-4444-8444-444444444444';
const U='55555555-5555-4555-8555-555555555555', W='66666666-6666-4666-8666-666666666666';
const input={jobId:J,visitId:V};
const staff=(id,overlap)=>({id,name:'Staff',companyId:A,role:'member',overlap});
const snapshot=(rows=[staff(U,true),staff(W,false)])=>({companyId:A,jobId:J,visitId:V,scheduledStart:new Date('2027-01-01T00:00:00Z'),scheduledEnd:new Date('2027-01-01T01:00:00Z'),rows});
function db(rows){return {calls:[],async query(sql,args){this.calls.push({sql,args});return {rows};}};}
test('one scoped read distinguishes conflict from absence of observed overlap, not availability',async()=>{
 const c=db([snapshot()]), result=await readVisitDispatchPreview(c,A,U,input);
 assert.deepEqual(result.rows.map(r=>r.conflict),['overlapping_active_visit','no_visit_overlap_observed']);
 assert.equal(result.proposalOnly,true);assert.equal(result.grantsAuthority,false);
 assert.equal(result.checkedScope,'overlapping_active_visits_only');assert.equal(c.calls.length,1);
 assert.deepEqual(c.calls[0].args,[A,U,J,V,'',100,0]);
 assert.match(c.calls[0].sql,/other.company_id=v.company_id/);
 assert.match(c.calls[0].sql,/other.id<>v.id/);
 assert.match(c.calls[0].sql,/other.status IN \('scheduled','arrived','in_progress'\)/);
 assert.match(c.calls[0].sql,/other.scheduled_start<v.scheduled_end AND other.scheduled_end>v.scheduled_start/);
 assert.match(c.calls[0].sql,/business_list_staff/);
 assert.doesNotMatch(c.calls[0].sql,/\b(?:INSERT|UPDATE|DELETE)\b/i);
 assert.doesNotMatch(JSON.stringify(result),/otherVisit|travelMinutes|capacityMinutes/);
});
test('missing, terminal or foreign target cannot produce a preview',async()=>{
 const c=db([]);assert.equal(await readVisitDispatchPreview(c,A,U,input),null);
 assert.match(c.calls[0].sql,/v.company_id=\$1 AND v.work_order_id=\$3 AND v.id=\$4/);
 assert.match(c.calls[0].sql,/v.status='scheduled' AND j.status NOT IN \('completed','cancelled'\)/);
 await assert.rejects(readVisitDispatchPreview(db([{...snapshot(),companyId:B}]),A,U,input),/Invalid dispatch snapshot/);
});
test('malformed, duplicate and foreign staff evidence fails closed',async()=>{
 for(const rows of [[{...staff(U,true),companyId:B}],[staff(U,false),staff(U,true)],[staff(U,null)],[{...staff(U,false),role:'guest'}]]) {
  await assert.rejects(readVisitDispatchPreview(db([snapshot(rows)]),A,U,input),/Invalid dispatch candidate/);
 }
 await assert.rejects(readVisitDispatchPreview(db([snapshot()]),A,U,{...input,limit:1}),/Invalid dispatch snapshot/);
});
test('bounded request, explicit empty page and invalid input rejected before SQL',async()=>{
 const c=db([snapshot([])]);assert.deepEqual((await readVisitDispatchPreview(c,A,U,{...input,search:' clean ',limit:1,offset:100})).rows,[]);
 assert.deepEqual(c.calls[0].args,[A,U,J,V,'clean',1,100]);
 const bad=db([]);for(const extra of [{visitId:'bad'},{limit:101},{offset:-1},{search:'x'.repeat(101)}]) await assert.rejects(readVisitDispatchPreview(bad,A,U,{...input,...extra}),TypeError);
 assert.equal(bad.calls.length,0);
});
test('existing business HTTP authority refuses members before preview and does not audit reads',async()=>{
 for(const role of ['member','owner']){
  const calls=[];const client={async query(sql,args){calls.push(sql);return {rows:sql.includes('business_actor_role')?[{role}]:[snapshot()]};}};
  // businessHandler's run order is client, company, input, actor.
  const mounted=businessHandler({transact:async(company,work)=>{assert.equal(company,A);return work(client);},parse:()=>input,run:(c,co,i,actor)=>readVisitDispatchPreview(c,co,actor,i)});
  const out={status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await mounted({user:{id:U,companyId:A}},out);
  assert.equal(out.code,role==='owner'?200:403);assert.equal(calls.length,role==='owner'?2:1);
  assert.ok(calls.every(sql=>!sql.includes('business_append_audit')));
 }
});
test('native route registers authenticated preview in the server',()=>{
 const route=readFileSync(new URL('../../server/routes/core/visit-dispatch-routes.ts',import.meta.url),'utf8');
 const root=readFileSync(new URL('../../server/routes.ts',import.meta.url),'utf8');
 assert.match(route,/authenticateToken as RequestHandler,handler as RequestHandler/);
 assert.match(route,/businessHandler\(/);assert.match(route,/withTenant\(pool,companyId,work\)/);
 assert.match(root,/registerVisitDispatchRoutes\(app\)/);
});
