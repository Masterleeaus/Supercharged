import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';
import { listServices, findActiveService, createService, replaceService } from '../../server/modules/business/service-catalogue.mjs';
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const input={name:'Clean',pricingMode:'fixed',rateCents:8500,currency:'AUD',durationMinutes:60};
test('catalogue isolation, write guards, versioning, archival and rollback', {skip:enabled?false:'requires disposable PostgreSQL'}, async()=>{
 const scratch=await createScratchDatabase();
 const client=new pg.Client({connectionString:scratch.url}), pool=new pg.Pool({connectionString:scratch.url});
 await client.connect();
 try {
  await ensureRestrictedRole(client);
  await client.query('CREATE TABLE companies (id uuid PRIMARY KEY)');
  await client.query('INSERT INTO companies VALUES ($1),($2)',[A,B]);
  await client.query(readMigration('0046_business_services'));
  await client.query(readMigration('0046_business_services'));
  const scoped=(company,fn)=>withTenant(pool,company,fn,{appRole:'desk_app'});
  const a=await scoped(A,c=>createService(c,A,input));
  const b=await scoped(B,c=>createService(c,B,{...input,name:'Other'}));
  assert.deepEqual((await scoped(A,c=>listServices(c,A))).map(x=>x.id),[a.id]);
  assert.equal(await scoped(A,c=>findActiveService(c,A,b.id)),null);
  assert.equal(await scoped(A,c=>replaceService(c,A,b.id,1,input)),null);
  await assert.rejects(scoped(A,c=>createService(c,B,input)),{code:'42501'});
  assert.equal((await scoped(A,c=>c.query('UPDATE business_services SET name=$1 WHERE id=$2',['Blocked',b.id]))).rowCount,0);
  await assert.rejects(scoped(A,c=>c.query('UPDATE business_services SET company_id=$1 WHERE id=$2',[B,a.id])),{code:'42501'});
  await assert.rejects(scoped(A,c=>c.query('DELETE FROM business_services WHERE id=$1',[a.id])),{code:'42501'});
  const updated=await scoped(A,c=>replaceService(c,A,a.id,1,{...input,active:false}));
  assert.equal(updated.version,2); assert.equal(updated.active,false);
  assert.equal(await scoped(A,c=>replaceService(c,A,a.id,1,input)),null);
  assert.equal(await scoped(A,c=>findActiveService(c,A,a.id)),null);
  assert.equal((await scoped(A,c=>listServices(c,A,{includeInactive:true}))).length,1);
  await client.query(readMigration('0046_business_services','down'));
  assert.equal((await client.query('SELECT count(*)::int AS n FROM business_services')).rows[0].n,2);
  await assert.rejects(scoped(A,c=>listServices(c,A)),{code:'42501'});
 } finally {await pool.end();await client.end();await scratch.drop();}
});
