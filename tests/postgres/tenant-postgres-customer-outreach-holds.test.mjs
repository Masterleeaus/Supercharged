// Real PostgreSQL acceptance of the canonical complaint read, not a complaint writer.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {withTenant} from '../../server/infrastructure/database/tenant-context.ts';
import {createScratchDatabase,enabled,ensureRestrictedRole,readMigration} from './support/tenancy-migration-chain.mjs';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
test('customer outreach hold: direct/job/property complaint links, native role and tenant isolation, no new writer',{skip:!enabled,timeout:90000},async()=>{
 const scratch=await createScratchDatabase();
 const db=new pg.Client({connectionString:scratch.url}),pool=new pg.Pool({connectionString:scratch.url});
 await db.connect();
 try{
  await ensureRestrictedRole(db);
  await db.query('CREATE TABLE users(id varchar PRIMARY KEY,is_active boolean NOT NULL DEFAULT true,is_deleted boolean NOT NULL DEFAULT false,name text NOT NULL DEFAULT \'User\')');
  await db.query('CREATE TABLE user_company_memberships(user_id varchar NOT NULL REFERENCES users(id),company_id uuid NOT NULL,role text NOT NULL,PRIMARY KEY(user_id,company_id))');
  await db.query('CREATE TABLE audit_logs(company_id uuid,user_id varchar,action text,resource_type text,resource_id text,metadata jsonb,severity text)');
  await db.query(readMigration('0014_workforce_tool_tables'));
  await db.query("INSERT INTO companies(id,name) VALUES($1,'A'),($2,'B')",[A,B]);
  await db.query("INSERT INTO users(id) VALUES('owner-a'),('member-a'),('owner-b')");
  await db.query("INSERT INTO user_company_memberships VALUES('owner-a',$1,'owner'),('member-a',$1,'member'),('owner-b',$2,'owner')",[A,B]);
  for(const m of ['0044_clients_properties','0047_quote_job_foundation','0050_business_api_authority','0069_customer_outreach_holds'])await db.query(readMigration(m));
  await db.query(readMigration('0069_customer_outreach_holds'));
  const a=(await db.query("INSERT INTO clients(company_id,name) VALUES($1,'A') RETURNING id",[A])).rows[0].id;
  const other=(await db.query("INSERT INTO clients(company_id,name) VALUES($1,'Other A') RETURNING id",[A])).rows[0].id;
  const b=(await db.query("INSERT INTO clients(company_id,name) VALUES($1,'B') RETURNING id",[B])).rows[0].id;
  const property=(await db.query("INSERT INTO properties(company_id,client_id,address) VALUES($1,$2,'Address') RETURNING id",[A,a])).rows[0].id;
  const job=(await db.query("INSERT INTO work_orders(company_id,client_id,title,total_cents,currency) VALUES($1,$2,'Service',100,'AUD') RETURNING id",[A,a])).rows[0].id;
  const scope=(co,fn)=>withTenant(pool,co,fn,{appRole:'desk_app'});
  const check=(co,actor,client,claim=co)=>scope(co,async t=>(await t.query('SELECT public.business_customer_outreach_hold($1,$2,$3) AS hold',[claim,actor,client])).rows[0].hold);
  assert.equal(await check(A,'owner-a',a),false);
  assert.equal(await check(A,'member-a',a),null);
  assert.equal(await check(A,'owner-b',a),null);
  assert.equal(await check(A,'owner-a',b),null);
  assert.equal(await check(B,'owner-b',a,A),null);
  await db.query("INSERT INTO complaints(company_id,client_id,summary) VALUES($1,$2,'Foreign')",[B,b]);
  await db.query("INSERT INTO complaints(company_id,client_id,summary) VALUES($1,$2,'Different customer')",[A,other]);
  assert.equal(await check(A,'owner-a',a),false);
  assert.equal(await check(B,'owner-b',b),true);
  for(const [column,value] of [['client_id',a],['property_id',property],['work_order_id',job]]){
   const id=(await db.query("INSERT INTO complaints(company_id,"+column+",summary) VALUES($1,$2,'Unresolved') RETURNING id",[A,value])).rows[0].id;
   assert.equal(await check(A,'owner-a',a),true);
   await db.query("UPDATE complaints SET status='investigating' WHERE id=$1",[id]);
   assert.equal(await check(A,'owner-a',a),true);
   await db.query("UPDATE complaints SET status='resolved' WHERE id=$1",[id]);
   assert.equal(await check(A,'owner-a',a),false);
  }
  // Contradictory links hold both customers until a human reconciles the complaint.
  const conflict=(await db.query("INSERT INTO complaints(company_id,client_id,work_order_id,summary) VALUES($1,$2,$3,'Conflicting identity') RETURNING id",[A,other,job])).rows[0].id;
  assert.equal(await check(A,'owner-a',a),true);
  await db.query("UPDATE complaints SET status='closed' WHERE id=$1",[conflict]);
  assert.equal(await check(A,'owner-a',a),false);
  await assert.rejects(scope(A,t=>t.query("INSERT INTO complaints(company_id,client_id,summary) VALUES($1,$2,'Not granted')",[A,a])),{code:'42501'});
  await db.query("UPDATE users SET is_active=false WHERE id='owner-a'");
  assert.equal(await check(A,'owner-a',a),null);
  await db.query(readMigration('0069_customer_outreach_holds','down'));
  await assert.rejects(check(A,'owner-a',a),{code:'42883'});
  assert.equal((await db.query("SELECT count(*)::int AS n FROM complaints")).rows[0].n,6);
 } finally {await pool.end();await db.end();await scratch.drop();}
});
