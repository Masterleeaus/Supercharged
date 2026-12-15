import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createOverdueSettings } from '../../server/workforce/smart-tasks/overdue-settings.ts';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createDefinitionStore } from '../../server/workforce/smart-tasks/definition-store.ts';
import { getTemplate } from '../../server/workforce/smart-tasks/templates.ts';
import { tickTenantOverdueSchedule } from '../../server/workforce/smart-tasks/tenant-overdue-schedule.ts';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const activate=expectedRevision=>({action:'activate',expectedRevision,confirmed:true});
const pause=expectedRevision=>({action:'pause',expectedRevision});

test('owner settings activate and pause atomically with canonical calendar and live authority', {skip:!enabled}, async()=>{
 const scratch=await createScratchDatabase(), admin=new pg.Client({connectionString:scratch.url});
 const pool=new pg.Pool({connectionString:scratch.url,max:4});
 try{
  await admin.connect();await ensureRestrictedRole(admin);
  await admin.query(`CREATE TABLE users(id varchar PRIMARY KEY,name text NOT NULL DEFAULT '',is_active boolean NOT NULL DEFAULT true,is_deleted boolean NOT NULL DEFAULT false);
  CREATE TABLE audit_logs(id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,user_id varchar REFERENCES users(id),company_id uuid,
   action text NOT NULL,resource_type text,resource_id varchar,metadata jsonb,severity text NOT NULL DEFAULT 'info',created_at timestamp NOT NULL DEFAULT now());`);
  for(const m of ['0014_workforce_tool_tables','0017_user_company_memberships','0041_company_invitations','0044_clients_properties','0047_quote_job_foundation','0048_service_invoices','0050_business_api_authority','0058_smart_task_definitions','0059_smart_task_run_claims','0060_smart_task_calendar_cursors']) await admin.query(readMigration(m));
  await admin.query('GRANT USAGE ON SCHEMA public TO desk_app');
  await admin.query("INSERT INTO companies(id,name) VALUES($1,'A'),($2,'B')",[A,B]);
  await admin.query("INSERT INTO users(id) VALUES('a-owner'),('a-admin'),('a-member'),('b-owner')");
  await admin.query("INSERT INTO user_company_memberships(user_id,company_id,role) VALUES('a-owner',$1,'owner'),('a-admin',$1,'admin'),('a-member',$1,'member'),('b-owner',$2,'owner')",[A,B]);
  let allow=true, timezone='Australia/Melbourne';
  const calls=[];
  const deps={pool,authorize:async input=>{calls.push(input);return allow;},timezone:async()=>timezone};
  const settings=(companyId,actorUserId)=>createOverdueSettings({companyId,actorUserId},deps);
  const a=settings(A,'a-owner'), b=settings(B,'b-owner'), adminA=settings(A,'a-admin');
  const counts=async()=> (await admin.query('SELECT (SELECT count(*)::int FROM smart_task_heads) AS heads,(SELECT count(*)::int FROM smart_task_calendar_cursors) AS cursors')).rows[0];
  assert.equal((await a.get()).state,'not_configured');
  await assert.rejects(settings(A,'a-member').get(),{code:'forbidden'});
  await assert.rejects(settings(A,'b-owner').change(activate(null)),{code:'forbidden'});
  await assert.rejects(a.change({action:'activate',expectedRevision:null,confirmed:false}),{code:'invalid_change'});
  await assert.rejects(a.change({...activate(null),companyId:B}),{code:'invalid_change'});
  await assert.rejects(a.change({action:'activate',expectedRevision:null,get confirmed(){throw Error('getter called');}}),{code:'invalid_change'});
  await assert.rejects(a.change(activate(null)),{code:'unavailable'});
  assert.deepEqual(await counts(),{heads:0,cursors:0});
  await admin.query(readMigration('0061_smart_task_effect_receipts'));
  allow=false;
  await assert.rejects(a.change(activate(null)),{code:'forbidden'});
  assert.deepEqual(await counts(),{heads:0,cursors:0});
  allow=true;timezone='Invalid/Timezone';
  await assert.rejects(a.change(activate(null)));
  assert.deepEqual(await counts(),{heads:0,cursors:0}); // head and cursor rolled back together
  timezone='Australia/Melbourne';
  const raced=await Promise.allSettled([a.change(activate(null)),a.change(activate(null))]);
  assert.equal(raced.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(raced.find(x=>x.status==='rejected').reason.code,'conflict');
  const active=await a.get();
  assert.deepEqual(active,{taskId:'overdue-invoice-check',state:'active',revision:2,version:'1.0.0',scheduleRegistered:true,timezone:'Australia/Melbourne',at:'09:00',customerContact:false});
  assert.deepEqual(await counts(),{heads:1,cursors:1});
  assert.deepEqual(await a.change(activate(active.revision)),active);
  assert.equal((await b.get()).state,'not_configured');
  assert.deepEqual(await counts(),{heads:1,cursors:1});
  assert.ok(calls.some(x=>x.action==='staff_tasks.create'));
  assert.ok(calls.some(x=>x.action==='invoices.overdue_summary'));
  const tick=await tickTenantOverdueSchedule(A,{pool,now:()=>Date.now(),authorize:deps.authorize});
  assert.ok(['advanced','current'].includes(tick.status));
  timezone='UTC';
  await assert.rejects(a.change(activate(active.revision)),{code:'activation_requires_pause'});
  allow=false;
  const paused=await adminA.change(pause(active.revision));
  assert.equal(paused.state,'paused');assert.equal(paused.scheduleRegistered,false);
  await assert.rejects(a.change(pause(active.revision)),{code:'conflict'});
  await assert.rejects(a.change(activate(paused.revision)),{code:'forbidden'});
  allow=true;
  const resumed=await adminA.change(activate(paused.revision));
  assert.equal(resumed.revision,4);assert.equal(resumed.timezone,'UTC');
  assert.deepEqual(await counts(),{heads:1,cursors:2});
  assert.equal((await admin.query('SELECT owner_user_id FROM smart_task_heads WHERE company_id=$1',[A])).rows[0].owner_user_id,'a-owner');
  await admin.query("DELETE FROM user_company_memberships WHERE company_id=$1 AND user_id='a-owner'",[A]);
  await assert.rejects(adminA.change(activate(resumed.revision)),{code:'forbidden'});
  assert.equal((await adminA.change(pause(resumed.revision))).state,'paused');
  // A legacy active head without a cursor must be paused and explicitly resumed,
  // rather than silently retroactively scheduling a historical activation.
  await withTenant(pool,B,async db=>{
   const store=createDefinitionStore(db);
   const draft=await store.create(B,'b-owner',getTemplate('overdue-invoice-check'));
   await store.move(B,draft.taskId,draft.revision,'active');
  },{appRole:'desk_app'});
  const partial=await b.get();
  assert.equal(partial.state,'active');assert.equal(partial.scheduleRegistered,false);
  await assert.rejects(b.change(activate(partial.revision)),{code:'activation_requires_pause'});
  assert.equal((await b.change(pause(partial.revision))).state,'paused');
  assert.equal((await b.change(activate(3))).scheduleRegistered,true);
  assert.equal((await admin.query('SELECT count(*)::int AS n FROM staff_tasks')).rows[0].n,0);
  assert.equal((await admin.query('SELECT count(*)::int AS n FROM smart_task_effect_receipts')).rows[0].n,0);
 }finally{await pool.end();await admin.end();await scratch.drop();}
});
