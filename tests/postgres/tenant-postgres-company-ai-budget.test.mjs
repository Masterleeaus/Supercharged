import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createCompanyAiBudgetStore, readCompanyAiBudget } from '../../server/workforce/runtime/company-ai-budget.ts';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
test('monthly company budgets: owner-only revisions, isolation, audit and shared reservation lock', {skip:enabled?false:'requires disposable PostgreSQL'},async()=>{
 const scratch=await createScratchDatabase(),db=new pg.Client({connectionString:scratch.url}),pool=new pg.Pool({connectionString:scratch.url,max:4});
 await db.connect();
 try{
  await ensureRestrictedRole(db);
  await db.query(`CREATE TABLE companies(id uuid PRIMARY KEY,name text NOT NULL);
   CREATE TABLE users(id varchar PRIMARY KEY,name text NOT NULL DEFAULT '',is_active boolean NOT NULL DEFAULT true,is_deleted boolean NOT NULL DEFAULT false);
   CREATE TABLE user_company_memberships(user_id varchar NOT NULL REFERENCES users(id),company_id uuid NOT NULL REFERENCES companies(id),role text NOT NULL,PRIMARY KEY(user_id,company_id));
   CREATE TABLE audit_logs(id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,user_id varchar,company_id uuid,action text NOT NULL,resource_type text,resource_id varchar,metadata jsonb,severity text NOT NULL DEFAULT 'info',created_at timestamp NOT NULL DEFAULT now());
   GRANT USAGE ON SCHEMA public TO desk_app;`);
  await db.query("INSERT INTO companies VALUES($1,'A'),($2,'B')",[A,B]);
  await db.query("INSERT INTO users(id) VALUES('owner-a'),('admin-a'),('owner-b')");
  await db.query("INSERT INTO user_company_memberships VALUES('owner-a',$1,'owner'),('admin-a',$1,'admin'),('owner-b',$2,'owner')",[A,B]);
  await db.query(readMigration('0050_business_api_authority'));
  await db.query(readMigration('0077_company_ai_monthly_budget'));
  await db.query(readMigration('0077_company_ai_monthly_budget'));
  const store=createCompanyAiBudgetStore(pool),scope=(co,fn)=>withTenant(pool,co,fn,{appRole:'desk_app'});
  const change=(tokens,micros,rev)=>({companyMonthlyTokens:tokens,companyMonthlyAudMicros:micros,expectedRevision:rev});
  assert.equal(await store.read(A,'owner-a'),null);
  await assert.rejects(store.set(A,'admin-a',change(100,null,null)),{code:'42501'});
  await assert.rejects(store.set(A,'owner-b',change(100,null,null)),{code:'42501'});
  await assert.rejects(store.set(A,'owner-a',change(null,null,null)),/Invalid AI budget/);
  assert.deepEqual(await store.set(A,'owner-a',change(100,500, null)),{companyMonthlyTokens:100,companyMonthlyAudMicros:500,revision:1});
  assert.equal(await scope(B,c=>readCompanyAiBudget(c,B)),null);
  await assert.rejects(scope(A,c=>c.query('UPDATE public.company_ai_monthly_budgets SET monthly_tokens=999')),{code:'42501'});
  await assert.rejects(store.set(A,'owner-a',change(200,null,null)),{code:'40001'});
  const raced=await Promise.allSettled([store.set(A,'owner-a',change(70,null,1)),store.set(A,'owner-a',change(80,null,1))]);
  assert.equal(raced.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(raced.find(r=>r.status==='rejected').reason.code,'40001');
  await db.query('BEGIN');
  let pending;
  try{
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1::text,710))',[A]);
   pending=store.set(A,'owner-a',change(40,null,2));
   let waited=false;
   for(let i=0;i<200;i++){const r=await db.query("SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory' AND NOT granted");if(r.rows[0].n){waited=true;break;}await new Promise(r=>setTimeout(r,25));}
   assert.ok(waited,'budget writer must wait behind reservation lock');
   await db.query('COMMIT');
  }catch(error){await db.query('ROLLBACK');if(pending)await pending.catch(()=>{});throw error;}
  assert.deepEqual(await pending,{companyMonthlyTokens:40,revision:3});
  const audit=(await db.query("SELECT metadata FROM audit_logs WHERE action='ai.monthly_budget.set' ORDER BY (metadata->>'revision')::int")).rows;
  assert.equal(audit.length,3);assert.equal(audit[0].metadata.fromTokens,null);assert.equal(audit[2].metadata.toTokens,40);
  await db.query("UPDATE user_company_memberships SET role='member' WHERE user_id='owner-a'");
  await assert.rejects(store.set(A,'owner-a',change(100,null,3)),{code:'42501'});
  await assert.rejects(db.query(readMigration('0077_company_ai_monthly_budget','down')),{code:'55000'});
  await db.query('ROLLBACK');
 }finally{await pool.end();await db.end();await scratch.drop();}
});
