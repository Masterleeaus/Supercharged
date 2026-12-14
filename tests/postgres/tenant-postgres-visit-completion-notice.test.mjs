import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {withTenant} from '../../server/infrastructure/database/tenant-context.ts';
import {createScratchDatabase,enabled,ensureRestrictedRole,readMigration} from './support/tenancy-migration-chain.mjs';
import {createJobVisit,assignJobVisit,changeJobVisit,changeWorkOrder} from '../../server/modules/business/job-visit-store.mjs';
import {inspectVisitCompletionNotice} from '../../server/modules/business/visit-completion-notice.mjs';

const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',U='33333333-3333-4333-8333-333333333333';
test('visit notice reads real notes and signoffs only in pinned tenant scope',{skip:enabled?false:'requires disposable PostgreSQL'},async()=>{
 const scratch=await createScratchDatabase();
 const db=new pg.Client({connectionString:scratch.url}),pool=new pg.Pool({connectionString:scratch.url});
 await db.connect();
 try{
  await ensureRestrictedRole(db);
  await db.query('CREATE TABLE users(id varchar PRIMARY KEY,is_active boolean NOT NULL DEFAULT true,is_deleted boolean NOT NULL DEFAULT false)');
  await db.query('CREATE TABLE user_company_memberships(user_id varchar NOT NULL REFERENCES users(id),company_id uuid NOT NULL,PRIMARY KEY(user_id,company_id))');
  await db.query(readMigration('0014_workforce_tool_tables'));
  await db.query("INSERT INTO companies(id,name) VALUES($1,'A'),($2,'B')",[A,B]);
  for(const m of ['0044_clients_properties','0047_quote_job_foundation','0049_job_visits']) await db.query(readMigration(m));
  await db.query('INSERT INTO users(id) VALUES($1)',[U]);
  await db.query('INSERT INTO user_company_memberships VALUES($1,$2)',[U,A]);
  const customer=(await db.query("INSERT INTO clients(company_id,name) VALUES($1,'Customer') RETURNING id",[A])).rows[0].id;
  const job=(await db.query("INSERT INTO work_orders(company_id,client_id,title,status,total_cents,currency) VALUES($1,$2,'Clean','draft',11000,'AUD') RETURNING id",[A,customer])).rows[0].id;
  const scope=(co,fn)=>withTenant(pool,co,fn,{appRole:'desk_app'});
  const start=new Date('2027-01-01T00:00:00Z'),end=new Date('2027-01-01T01:00:00Z');
  const noteVisit=await scope(A,c=>createJobVisit(c,A,job,start,end));
  const signVisit=await scope(A,c=>createJobVisit(c,A,job,end,new Date('2027-01-01T02:00:00Z')));
  const check=(tenant,company,j,v)=>scope(tenant,c=>inspectVisitCompletionNotice(c,company,j,v));
  assert.equal(await check(A,A,job,noteVisit.id),null);
  for(const v of [noteVisit,signVisit]) await scope(A,c=>assignJobVisit(c,A,job,v.id,U));
  await scope(A,c=>changeWorkOrder(c,A,job,'scheduled'));
  await scope(A,c=>changeWorkOrder(c,A,job,'in_progress'));
  for(const v of [noteVisit,signVisit]){
   await scope(A,c=>changeJobVisit(c,A,job,v.id,'arrived'));
   await scope(A,c=>changeJobVisit(c,A,job,v.id,'in_progress'));
  }
  await db.query("INSERT INTO job_signoffs(company_id,visit_id,signer_name,notes) VALUES($1,$2,'Private signer','Private evidence')",[A,signVisit.id]);
  await scope(A,c=>changeJobVisit(c,A,job,noteVisit.id,'completed','Private technician note'));
  await scope(A,c=>changeJobVisit(c,A,job,signVisit.id,'completed'));
  const note=await check(A,A,job,noteVisit.id),sign=await check(A,A,job,signVisit.id);
  assert.equal(note.evidencePresent,true);
  assert.equal(sign.evidencePresent,true);
  assert.equal(sign.kind,'visit.completed.internal');
  assert.notEqual(note.effectKey,sign.effectKey);
  assert.deepEqual(await check(A,A.toUpperCase(),job.toUpperCase(),signVisit.id.toUpperCase()),sign);
  assert.equal(JSON.stringify([note,sign]).includes('Private'),false);
  assert.equal(await check(B,A,job,signVisit.id),null);
  assert.equal(await check(A,B,job,signVisit.id),null);
  assert.equal(await check(A,A,noteVisit.id,signVisit.id),null);
  assert.equal(await inspectVisitCompletionNotice(db,A,job,signVisit.id),null,'even privileged connection needs an explicit tenant pin');
  assert.equal((await db.query('SELECT status FROM work_orders WHERE id=$1',[job])).rows[0].status,'in_progress');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM job_signoffs WHERE company_id=$1',[A])).rows[0].n,1);
 }finally{await pool.end();await db.end();await scratch.drop();}
});
