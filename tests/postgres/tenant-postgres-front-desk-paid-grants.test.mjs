import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createPaidSiteGrantStore, readGrantInput } from '../../server/infrastructure/front-desk/paid-grant-store.ts';

const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const C='33333333-3333-4333-8333-333333333333',D='44444444-4444-4444-8444-444444444444';
const E='55555555-5555-4555-8555-555555555555';
const empty={assistant:false,team:false};
const principal={kind:'front_desk_site',companyId:A,connectionId:C,siteId:'site-a'};
const draft={kind:'assistant.draft',requestId:E,text:'Draft a note'};
const start={kind:'team.start',requestId:E,role:'front-desk-booking-coordinator',text:'Review requests'};
const status={kind:'team.status',runId:E};

test('paid grant input requires exact booleans and observed revision, never roles or company overrides',()=>{
 const revision='1767225600.000000:none',input={...empty,revision};
 assert.deepEqual(readGrantInput(input),input);
 for(const value of [null,[],{},empty,{...input,team:1},{...input,revision:'bad'},{...input,companyId:B},{...input,role:'admin'}]) assert.equal(readGrantInput(value),null);
});

test('persisted grant defaults deny, survives store restart, isolates tenants and expires on re-pair',{skip:!enabled},async()=>{
 const scratch=await createScratchDatabase();
 const pool=new pg.Pool({connectionString:scratch.url,max:4});
 try {
  await ensureRestrictedRole(pool);
  await pool.query('GRANT USAGE ON SCHEMA public TO desk_app');
  await pool.query(readMigration('0030_tzfd_site_connections'));
  await pool.query(readMigration('0073_tzfd_paid_site_grants'));
  await pool.query(readMigration('0073_tzfd_paid_site_grants'));
  await pool.query("INSERT INTO public.tzfd_site_connections(id,company_id,site_id,secret_ciphertext,status,paired_at) VALUES($1,$2,'site-a','test','active','2026-01-01'),($3,$4,'site-b','test','active','2026-01-01')",[C,A,D,B]);
  const make=()=>createPaidSiteGrantStore((company,fn)=>withTenant(pool,company,fn,{appRole:'desk_app'}));
  let store=make();
  const flags=v=>v&&({assistant:v.assistant,team:v.team});
  const initial=await store.get(A,C);
  assert.deepEqual(flags(initial),empty);
  const change=async(grant,view)=>store.set(A,C,'owner-a',{...grant,revision:(view??await store.get(A,C)).revision});
  assert.equal(await store.allows(principal,draft),false);
  assert.equal(await store.get(B,C),null);
  assert.equal(await store.set(B,C,'foreign-owner',{assistant:true,team:true,revision:initial.revision}),null);
  assert.deepEqual(flags(await change({assistant:true,team:false},initial)),{assistant:true,team:false});
  assert.equal(await change({assistant:true,team:true},initial),null);
  assert.equal(await store.allows(principal,draft),true);
  assert.equal(await store.allows(principal,start),false);
  assert.equal(await store.allows({...principal,siteId:'site-b'},draft),false);
  assert.equal(await store.allows({...principal,companyId:B},draft),false);
  assert.equal(await store.allows({...principal,connectionId:D},draft),false);
  assert.deepEqual(flags(await change({assistant:true,team:true})),{assistant:true,team:true});
  store=make();
  assert.equal(await store.allows(principal,start),true);
  assert.equal(await store.allows(principal,status),true);
  assert.deepEqual((await pool.query('SELECT paid_grant_updated_by AS actor FROM public.tzfd_site_connections WHERE id=$1',[C])).rows,[{actor:'owner-a'}]);
  const beforeRepair=await store.get(A,C);
  await pool.query("UPDATE public.tzfd_site_connections SET paired_at='2026-02-01' WHERE id=$1",[C]);
  assert.deepEqual(flags(await store.get(A,C)),empty);
  assert.equal(await change({assistant:true,team:true},beforeRepair),null);
  assert.equal(await store.allows(principal,draft),false);
  assert.equal(await store.allows(principal,start),false);
  await change({assistant:false,team:true});
  assert.equal(await store.allows(principal,start),true);
  const stale=await store.get(A,C);
  const revoked=await change(empty,stale);
  assert.deepEqual(flags(revoked),empty);
  assert.equal(await change({assistant:true,team:true},stale),null);
  assert.equal(await store.allows(principal,status),false);
  const attempts=await Promise.all([change({assistant:true,team:true},revoked),change(empty,revoked)]);
  assert.equal(attempts.filter(Boolean).length,1);
  const beforeRevoke=await store.get(A,C);
  await pool.query("UPDATE public.tzfd_site_connections SET status='revoked' WHERE id=$1",[C]);
  assert.equal(await store.get(A,C),null);
  assert.equal(await store.allows(principal,draft),false);
  assert.equal(await change({assistant:true,team:true},beforeRevoke),null);
  await pool.query(readMigration('0073_tzfd_paid_site_grants','down'));
  assert.equal(await store.allows(principal,draft),false);
  await pool.query(readMigration('0073_tzfd_paid_site_grants'));
  assert.deepEqual(flags(await store.get(B,D)),empty);
 } finally {await pool.end();await scratch.drop();}
});
