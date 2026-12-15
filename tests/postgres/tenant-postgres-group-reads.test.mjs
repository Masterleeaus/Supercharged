// Handler-group reads pinned to one company per call (#489), against a disposable PostgreSQL database.
// estimates.list (group 01) and work_orders.list (group 04) run through the read tool definitions with the same
// tenant binding production uses: withTenant on the restricted desk_app role, one transaction per call.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createReadToolDefinitions } from '../../server/workforce/tools/read-handlers.ts';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';

test('group read tools run tenant-pinned on desk_app and return only the caller company’s quotes and jobs', {skip:!enabled}, async()=>{
 const scratch=await createScratchDatabase(), admin=new pg.Client({connectionString:scratch.url});
 const pool=new pg.Pool({connectionString:scratch.url,max:4});
 try{
  await admin.connect();
  await ensureRestrictedRole(admin);
  await admin.query(`CREATE TABLE users(id varchar PRIMARY KEY,name text NOT NULL DEFAULT '',is_active boolean NOT NULL DEFAULT true,is_deleted boolean NOT NULL DEFAULT false);
  CREATE TABLE audit_logs(id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,user_id varchar REFERENCES users(id),company_id uuid,
   action text NOT NULL,resource_type text,resource_id varchar,metadata jsonb,severity text NOT NULL DEFAULT 'info',created_at timestamp NOT NULL DEFAULT now());`);
  for(const m of ['0014_workforce_tool_tables','0017_user_company_memberships','0041_company_invitations','0044_clients_properties','0047_quote_job_foundation']) await admin.query(readMigration(m));
  await admin.query('GRANT USAGE ON SCHEMA public TO desk_app');
  await admin.query("INSERT INTO companies(id,name) VALUES($1,'A'),($2,'B')",[A,B]);
  const seed=async(co,name)=>{
   const client=(await admin.query('INSERT INTO clients(company_id,name) VALUES($1,$2) RETURNING id',[co,name])).rows[0].id;
   const quote=(await admin.query("INSERT INTO estimates(company_id,client_id,subtotal_cents,tax_cents,total_cents,currency) VALUES($1,$2,1000,0,1000,'AUD') RETURNING id",[co,client])).rows[0].id;
   const job=(await admin.query("INSERT INTO work_orders(company_id,client_id,title,status,total_cents,currency) VALUES($1,$2,'Clean','draft',1000,'AUD') RETURNING id",[co,client])).rows[0].id;
   return {quote,job};
  };
  const a=await seed(A,'Customer A'), b=await seed(B,'Customer B');

  const seen=[];
  const tenantReads={
   run:(companyId,work)=>withTenant(pool,companyId,async client=>{
    const probe=(await client.query("SELECT current_user AS role, current_setting('app.company_id',true) AS company")).rows[0];
    seen.push(probe);
    return work({async query(text,values){const r=await client.query(text,[...values]);return {rows:r.rows,rowCount:r.rows.length};}});
   },{appRole:'desk_app'}),
  };
  const none={async listBookings(){return [];},async getBooking(){return null;},async listInvoices(){return [];},async getInvoice(){return null;},async listPayments(){return [];}};
  const tools=Object.fromEntries(createReadToolDefinitions(none,undefined,tenantReads).map(d=>[d.id,d]));
  const ctx=co=>({companyId:co,signal:new AbortController().signal});

  const quotesA=await tools['estimates.list'].handler({},ctx(A));
  assert.deepEqual(quotesA.rows.map(r=>r.id),[a.quote]);
  const jobsA=await tools['work_orders.list'].handler({},ctx(A));
  assert.deepEqual(jobsA.rows.map(r=>r.id),[a.job]);
  const jobsB=await tools['work_orders.list'].handler({},ctx(B));
  assert.deepEqual(jobsB.rows.map(r=>r.id),[b.job]);
  assert.deepEqual(seen,[{role:'desk_app',company:A},{role:'desk_app',company:A},{role:'desk_app',company:B}]);

  // Row-level security pins the company even if a query forgot its own filter.
  const leaked=await tenantReads.run(A,db=>db.query('SELECT id FROM work_orders',[]));
  assert.deepEqual(leaked.rows.map(r=>r.id),[a.job]);
  // A company id in the input is refused; reads change nothing.
  await assert.rejects(tools['work_orders.list'].handler({companyId:B},ctx(A)));
  assert.equal((await admin.query('SELECT count(*)::int AS n FROM work_orders')).rows[0].n,2);
 }finally{await pool.end();await admin.end();await scratch.drop();}
});
