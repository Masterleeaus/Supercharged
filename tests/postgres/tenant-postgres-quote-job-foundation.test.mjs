import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {withTenant} from '../../server/infrastructure/database/tenant-context.ts';
import {createScratchDatabase,enabled,ensureRestrictedRole,readMigration} from './support/tenancy-migration-chain.mjs';
import {createJobFromApprovedQuote} from '../../server/modules/business/quote-job-store.mjs';
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
test('approved quote creates one job under concurrent requests, tenant isolation and immutable totals', {skip:enabled?false:'requires disposable PostgreSQL'}, async()=>{
 const scratch=await createScratchDatabase();
 const client=new pg.Client({connectionString:scratch.url}),pool=new pg.Pool({connectionString:scratch.url});
 await client.connect();
 try {
  await ensureRestrictedRole(client);
  await client.query('CREATE TABLE companies(id uuid PRIMARY KEY,name text NOT NULL)');
  await client.query("INSERT INTO companies VALUES($1,'A'),($2,'B')",[A,B]);
  await client.query(readMigration('0044_clients_properties'));
  await client.query(readMigration('0047_quote_job_foundation'));
  await client.query(readMigration('0047_quote_job_foundation'));
  const a=(await client.query("INSERT INTO clients(company_id,name) VALUES($1,'A customer') RETURNING id",[A])).rows[0].id;
  const b=(await client.query("INSERT INTO clients(company_id,name) VALUES($1,'B customer') RETURNING id",[B])).rows[0].id;
  const q=(await client.query("INSERT INTO estimates(company_id,client_id,status,subtotal_cents,tax_cents,total_cents,currency) VALUES($1,$2,'draft',10000,1000,11000,'AUD') RETURNING id",[A,a])).rows[0].id;
  const scoped=(co,fn)=>withTenant(pool,co,fn,{appRole:'desk_app'});
  await assert.rejects(scoped(A,c=>c.query("UPDATE estimates SET sent_at=now() WHERE id=$1",[q])),{code:'23514'});
  const sent=(await scoped(A,c=>c.query("UPDATE estimates SET status='sent',sent_at='2000-01-01' WHERE id=$1 RETURNING sent_at",[q]))).rows[0];
  assert.ok(sent.sent_at instanceof Date && sent.sent_at.getUTCFullYear()>2000);
  await assert.rejects(scoped(A,c=>c.query("UPDATE estimates SET status='expired' WHERE id=$1",[q])),{code:'23514'});
  await assert.rejects(scoped(A,c=>c.query("UPDATE estimates SET sent_at=NULL WHERE id=$1",[q])),{code:'23514'});
  await scoped(A,c=>c.query("UPDATE estimates SET status='approved' WHERE id=$1",[q]));
  const wrong=(await client.query("INSERT INTO work_orders(company_id,client_id,title,total_cents,currency) VALUES($1,$2,'Mismatch',1,'AUD') RETURNING id",[A,a])).rows[0].id;
  await assert.rejects(scoped(A,c=>c.query("UPDATE estimates SET work_order_id=$2 WHERE id=$1",[q,wrong])),{code:'23514'});
  await client.query("DELETE FROM work_orders WHERE id=$1",[wrong]);
  await assert.rejects(scoped(A,c=>c.query("INSERT INTO estimates(company_id,client_id,status) VALUES($1,$2,'approved')",[A,a])),{code:'23514'});
  assert.equal(await scoped(B,c=>createJobFromApprovedQuote(c,B,q,'Blocked')),null);
  await assert.rejects(scoped(A,c=>c.query("UPDATE estimates SET total_cents=0 WHERE id=$1",[q])),{code:'23514'});
  await assert.rejects(scoped(A,c=>c.query("INSERT INTO estimates(company_id,client_id) VALUES($1,$2)",[A,b])),{code:'23503'});
  const [one,two]=await Promise.all([scoped(A,c=>createJobFromApprovedQuote(c,A,q,'Clean')),scoped(A,c=>createJobFromApprovedQuote(c,A,q,'Clean'))]);
  assert.equal(one.id,two.id); assert.equal(Number(one.created)+Number(two.created),1);
  const jobs=await client.query('SELECT total_cents,currency FROM work_orders WHERE company_id=$1',[A]);
  assert.deepEqual(jobs.rows,[{total_cents:11000,currency:'AUD'}]);
  // A historical job may drift after the quote link was first validated.
  // Neither a mismatched amount/currency nor property identity can confirm a replay.
  for(const [sql,args] of [
   ['UPDATE work_orders SET total_cents=11001 WHERE id=$1',[one.id]],
   ["UPDATE work_orders SET currency='USD' WHERE id=$1",[one.id]],
  ]){
   await client.query(sql,args);
   await assert.rejects(scoped(A,c=>createJobFromApprovedQuote(c,A,q,'Clean')),/verified totals and currency/);
   await client.query("UPDATE work_orders SET total_cents=11000,currency='AUD' WHERE id=$1",[one.id]);
  }
  assert.deepEqual(await scoped(A,c=>createJobFromApprovedQuote(c,A,q,'Clean')),{id:one.id,created:false});
  assert.equal((await client.query('SELECT count(*)::int AS n FROM work_orders WHERE company_id=$1',[A])).rows[0].n,1);
  await client.query(readMigration('0047_quote_job_foundation','down'));
  assert.equal((await client.query('SELECT count(*)::int AS n FROM work_orders')).rows[0].n,1);
  await assert.rejects(scoped(A,c=>createJobFromApprovedQuote(c,A,q,'Blocked')),{code:'42501'});
 } finally {await pool.end();await client.end();await scratch.drop();}
});
