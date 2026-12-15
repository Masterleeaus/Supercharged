import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createDefinitionStore } from '../../server/workforce/smart-tasks/definition-store.ts';
import { createCalendarCursorStore } from '../../server/workforce/smart-tasks/calendar-cursor-store.ts';
import { recoverCalendarTask } from '../../server/workforce/smart-tasks/calendar-recovery.ts';
import { createTenantRunnerPorts } from '../../server/workforce/smart-tasks/tenant-runner-ports.ts';
import { runDurableSmartTask } from '../../server/workforce/smart-tasks/durable-runner.ts';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const migration='candidates/smart_task_calendar_cursors';
const owner='owner-1';
const definition={id:'calendar-metrics',version:'1.0.0',name:'Read calendar metrics',objective:'Read verified business metrics.',team:'operations',
 trigger:{type:'schedule',every:'1d',at:'09:00'},steps:[{id:'read',kind:'action',action:'reports.daily_metrics'}],
 timeoutMs:10000,maxAttempts:2,escalation:{action:'staff_tasks.create'}};

test('calendar recovery uses real tenant cursor CAS and committed runner checkpoints', {skip:!enabled}, async()=>{
 const scratch=await createScratchDatabase(), admin=new pg.Client({connectionString:scratch.url});
 const pool=new pg.Pool({connectionString:scratch.url,max:4});
 try{
  await admin.connect();
  await ensureRestrictedRole(admin);
  await admin.query('CREATE TABLE public.users(id varchar PRIMARY KEY)');
  await admin.query('CREATE TABLE public.companies(id uuid PRIMARY KEY)');
  await admin.query('GRANT USAGE ON SCHEMA public TO desk_app');
  await admin.query('INSERT INTO public.users(id) VALUES($1)',[owner]);
  await admin.query('INSERT INTO public.companies(id) VALUES($1),($2)',[A,B]);
  for(const m of ['candidates/smart_task_definitions','candidates/smart_task_run_claims',migration]) await admin.query(readMigration(m));
  await admin.query(readMigration(migration,'down'));
  await admin.query(readMigration(migration));
  const scope=(co,fn)=>withTenant(pool,co,fn,{appRole:'desk_app'});
  const draft=await scope(A,db=>createDefinitionStore(db).create(A,owner,definition));
  assert.equal(draft.state,'draft');
  assert.equal(await scope(A,db=>createCalendarCursorStore(db).initialize(A,definition.id,1,'Australia/Melbourne')),null);
  // Seed a past activation through the legitimate draft->active transition;
  // this is a disposable fixture, not a production clock override.
  await admin.query("UPDATE smart_task_heads SET state='active',revision=2,updated_at=now()-interval '3 days' WHERE company_id=$1 AND task_id=$2",[A,definition.id]);
  const initialize=()=>scope(A,db=>createCalendarCursorStore(db).initialize(A,definition.id,2,'Australia/Melbourne'));
  const initial=await initialize();
  assert.equal(initial.headRevision,2);
  assert.deepEqual(await initialize(),initial);
  await assert.rejects(scope(A,db=>createCalendarCursorStore(db).initialize(A,definition.id,2,'UTC')),/timezone already pinned/);
  assert.equal(await scope(B,db=>createCalendarCursorStore(db).current(A,definition.id)),null);
  assert.equal(await scope(B,db=>createCalendarCursorStore(db).initialize(A,definition.id,2,'UTC')),null);
  const cursorPort={
   current:(co,id)=>scope(co,db=>createCalendarCursorStore(db).current(co,id)),
   advance:(expected,t)=>scope(expected.companyId,db=>createCalendarCursorStore(db).advance(expected,t)),
  };
  const race=await Promise.all([cursorPort.advance(initial,initial.watermark+1000),cursorPort.advance(initial,initial.watermark+1000)]);
  assert.equal(race.filter(Boolean).length,1);
  assert.equal((await cursorPort.current(A,definition.id)).revision,2);
  const ports=createTenantRunnerPorts(pool,A);
  const called=[];
  const deps={cursors:cursorPort,claims:ports.claims,async dispatch(expected,slot){
   assert.equal(expected.headRevision,2);
   await runDurableSmartTask(A,definition.id,{kind:'schedule',ref:slot.ref,facts:{companyId:A}},{
    ...ports,now:()=>1000,authorize:async()=>true,actions:{async perform(req){called.push(req.runKey);return{ok:true,output:{jobsCompleted:0}};}},
   });
  }};
  const through=Number((await admin.query("SELECT floor(extract(epoch FROM now())*1000)::bigint::text AS ms")).rows[0].ms);
  const result=await recoverCalendarTask(A,definition.id,through,deps);
  assert.equal(result.status,'advanced');assert.equal(result.watermark,through);
  assert.ok(called.length>=2);assert.equal(new Set(called).size,called.length);
  for(const key of called) assert.equal((await ports.claims.get(A,key)).phase,'completed');
  assert.equal((await recoverCalendarTask(A,definition.id,through,deps)).status,'current');
  const paused=await scope(A,db=>createDefinitionStore(db).move(A,definition.id,2,'paused'));
  assert.equal(paused.state,'paused');
  assert.equal(await cursorPort.current(A,definition.id),null);
  assert.equal((await recoverCalendarTask(A,definition.id,through,deps)).status,'inactive');
  const resumed=await scope(A,db=>createDefinitionStore(db).move(A,definition.id,3,'active'));
  assert.equal(resumed.revision,4);
  const fresh=await scope(A,db=>createCalendarCursorStore(db).initialize(A,definition.id,4,'Australia/Melbourne'));
  assert.equal(fresh.headRevision,4);assert.equal(fresh.revision,1);assert.ok(fresh.watermark>=through);
  await assert.rejects(admin.query(readMigration(migration,'down')),{code:'55000'});
  await admin.query('ROLLBACK');
  assert.equal((await admin.query('SELECT count(*)::int AS n FROM smart_task_calendar_cursors')).rows[0].n,2);
 }finally{await pool.end();await admin.end();await scratch.drop();}
});
