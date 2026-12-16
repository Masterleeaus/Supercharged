import assert from 'node:assert/strict';
import express from 'express';
import pg from 'pg';
import {createScratchDatabase,enabled,ensureRestrictedRole,readMigration} from './tenancy-migration-chain.mjs';
assert.ok(enabled);
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const U='33333333-3333-4333-8333-333333333333',X='44444444-4444-4444-8444-444444444444',Y='55555555-5555-4555-8555-555555555555';
const scratch=await createScratchDatabase(), db=new pg.Client({connectionString:scratch.url});
let server,pool,authPool;
try{
 await db.connect();await ensureRestrictedRole(db);
 await db.query(`CREATE TABLE users(id varchar PRIMARY KEY,name text NOT NULL DEFAULT '',is_active boolean NOT NULL DEFAULT true,is_deleted boolean NOT NULL DEFAULT false);
 CREATE TABLE audit_logs(id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text,user_id varchar REFERENCES users(id),company_id uuid,action text NOT NULL,resource_type text,resource_id varchar,metadata jsonb,severity text NOT NULL DEFAULT 'info',created_at timestamp NOT NULL DEFAULT now());`);
 for(const m of ['0010c_chatbot','0014_workforce_tool_tables','0017_user_company_memberships','0041_company_invitations','0044_clients_properties','0046_business_services','0047_quote_job_foundation','0048_service_invoices','0049_job_visits','0050_business_api_authority'])await db.query(readMigration(m));
 await db.query("INSERT INTO companies(id,name) VALUES($1,'Alpha'),($2,'Beta')",[A,B]);
 await db.query("INSERT INTO users(id) VALUES($1),($2),($3),('legacy')",[U,X,Y]);
 await db.query("INSERT INTO user_company_memberships(user_id,company_id,role) VALUES ($1,$4,'member'),($2,$4,'member'),($3,$5,'member'),('legacy',$4,'member')",[U,X,Y,A,B]);
 async function seed(co,actor,title){
  const customer=(await db.query("INSERT INTO clients(company_id,name) VALUES($1,'Customer') RETURNING id",[co])).rows[0].id;
  const job=(await db.query("INSERT INTO work_orders(company_id,client_id,title,status,total_cents,currency) VALUES($1,$2,$3,'draft',100,'AUD') RETURNING id",[co,customer,title])).rows[0].id;
  return (await db.query("INSERT INTO visits(company_id,work_order_id,assigned_user_id,scheduled_start,scheduled_end) VALUES($1,$2,$3,'2027-01-01T00:00:00Z','2027-01-01T01:00:00Z') RETURNING id",[co,job,actor])).rows[0].id;
 }
 const own=await seed(A,U,'Own visit'),other=await seed(A,X,'Other staff'),foreign=await seed(B,Y,'Foreign visit');
 process.env.DATABASE_URL=scratch.url;delete process.env.AUTH_DATABASE_URL;delete process.env.AUTH_SECRETS_ISOLATED;
 process.env.NODE_ENV='test';process.env.JWT_SECRET='disposable-assigned-visits-test-secret';process.env.DESK_APP_DB_ROLE='desk_app';
 const database=await import('../../../server/db.ts');pool=database.pool;authPool=database.authPool;
 const {authenticateToken,generateShortAccessToken}=await import('../../../server/middleware/auth.ts');
 const {registerAssignedVisitRoutes}=await import('../../../server/routes/core/assigned-visit-routes.ts');
 const {registerBusinessWorkflowRoutes}=await import('../../../server/routes/core/business-workflow-routes.ts');
 const app=express();app.use(express.json());registerAssignedVisitRoutes(app,{pool,authenticate:authenticateToken});registerBusinessWorkflowRoutes(app);
 server=await new Promise((resolve,reject)=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));s.once('error',reject);});
 const base='http://127.0.0.1:'+server.address().port+'/api/desk/business';
 const token=(actor,co)=>generateShortAccessToken(actor,'admin',co); // deliberately stale/high JWT role
 async function call(path,auth,expected=200){
  const res=await fetch(base+path,{headers:auth?{authorization:'Bearer '+auth}:{}});
  const body=await res.json();assert.equal(res.status,expected,JSON.stringify(body));
  if(path.startsWith('/my-visits'))assert.equal(res.headers.get('cache-control'),'no-store');
  return body.data;
 }
 const u=token(U,A),x=token(X,A),y=token(Y,B);
 assert.deepEqual((await call('/my-visits',u)).rows.map(r=>r.id),[own]);
 assert.deepEqual((await call('/my-visits',x)).rows.map(r=>r.id),[other]);
 assert.deepEqual((await call('/my-visits',y)).rows.map(r=>r.id),[foreign]);
 assert.deepEqual((await call('/my-visits',token('legacy',A))).rows,[]);
 assert.deepEqual((await call('/my-visits?offset=100',u)).rows,[]);
 await call('/my-visits?staffUserId='+X,u,400);await call('/my-visits?companyId='+B,u,400);
 await call('/my-visits?offset=1',u,400);await call('/my-visits',null,401);
 await call('/my-visits',token(U,B),403);await call('/services',u,403);await call('/jobs',u,403);
 await db.query("UPDATE users SET is_active=false WHERE id=$1",[X]);await call('/my-visits',x,403);
 await db.query("DELETE FROM user_company_memberships WHERE user_id=$1 AND company_id=$2",[U,A]);await call('/my-visits',u,403);
 assert.equal((await db.query('SELECT count(*)::int AS n FROM audit_logs')).rows[0].n,0);
 console.log('ASSIGNED_VISITS_ACCEPTANCE_OK');
}finally{
 if(server)await new Promise(resolve=>server.close(resolve));
 if(pool)await pool.end();if(authPool&&authPool!==pool)await authPool.end();
 await db.end();await scratch.drop();
}
