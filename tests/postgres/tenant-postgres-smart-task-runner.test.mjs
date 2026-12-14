import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createDefinitionStore } from '../../server/workforce/smart-tasks/definition-store.ts';
import { runDurableSmartTask } from '../../server/workforce/smart-tasks/durable-runner.ts';
import { createTenantRunnerPorts } from '../../server/workforce/smart-tasks/tenant-runner-ports.ts';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const owner='owner-1';
const definition={id:'read-metrics',version:'1.0.0',name:'Read metrics',objective:'Read verified business metrics.',team:'operations',
 trigger:{type:'manual'},steps:[{id:'read',kind:'action',action:'reports.daily_metrics'}],
 timeoutMs:10000,maxAttempts:2,escalation:{action:'staff_tasks.create'}};

test('durable runner commits checkpoints before dispatch and refuses replay in real PostgreSQL', {skip:!enabled}, async()=>{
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
  for(const m of ['candidates/smart_task_definitions','candidates/smart_task_run_claims']) await admin.query(readMigration(m));
  await withTenant(pool,A,async db=>{
   const store=createDefinitionStore(db);
   const draft=await store.create(A,owner,definition);
   assert.equal((await store.move(A,definition.id,draft.revision,'active')).state,'active');
  });
  const ports=createTenantRunnerPorts(pool,A);
  const foreign=createTenantRunnerPorts(pool,B);
  assert.equal(await foreign.definitions.current(B,definition.id),null);
  assert.throws(()=>ports.definitions.current(B,definition.id),/company mismatch/);
  const effects=[];
  let allow=true;
  const deps={...ports,now:()=>1000,authorize:async()=>allow,actions:{async perform(req){
   assert.equal(req.companyId,A);
   assert.equal(req.action,'reports.daily_metrics');
   // Independent privileged connection observes committed checkpoint, not
   // an uncommitted row held open across dispatch.
   const row=(await admin.query('SELECT phase,next_step FROM public.smart_task_run_claims WHERE company_id=$1 AND run_key=$2',[A,req.runKey])).rows[0];
   assert.deepEqual(row,{phase:'executing',next_step:0});
   effects.push(req.runKey);
   if(effects.length===2) throw Error('synthetic lost response');
   return {ok:true,output:{jobsCompleted:0}};
  }}};
  const trigger=ref=>({kind:'manual',ref,facts:{companyId:A}});
  const execute=ref=>runDurableSmartTask(A,definition.id,trigger(ref),deps);
  const results=await Promise.all([execute('once'),execute('once')]);
  assert.deepEqual(results.map(r=>r.receipt.outcome).sort(),['completed','duplicate']);
  assert.equal(effects.length,1);
  assert.equal((await ports.claims.get(A,effects[0])).phase,'completed');
  assert.equal(await foreign.claims.get(B,effects[0]),null);
  assert.throws(()=>ports.claims.get(B,effects[0]),/company mismatch/);
  await assert.rejects(execute('interrupted'),/synthetic lost response/);
  const recreated=createTenantRunnerPorts(pool,A);
  assert.equal((await recreated.claims.get(A,effects[1])).phase,'uncertain');
  assert.equal((await runDurableSmartTask(A,definition.id,trigger('interrupted'),{...deps,...recreated})).receipt.outcome,'duplicate');
  assert.equal(effects.length,2);
  allow=false;
  await assert.rejects(execute('denied'),/authorization_denied/);
  assert.equal((await admin.query('SELECT count(*)::int AS n FROM public.smart_task_run_claims')).rows[0].n,2);
 }finally{await pool.end();await admin.end();await scratch.drop();}
});
