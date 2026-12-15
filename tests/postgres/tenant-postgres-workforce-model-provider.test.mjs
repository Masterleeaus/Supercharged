import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createTenantModelProvider } from '../../server/workforce/runtime/tenant-model-provider.ts';
import { inspectModelCallReceipt } from '../../server/workforce/runtime/model-usage-receipt.mjs';
import { withTenant } from '../../server/infrastructure/database/tenant-context.ts';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C='cccccccc-cccc-4ccc-8ccc-cccccccccccc', D='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const env={WORKFORCE_MODEL_ENABLED:'true',WORKFORCE_OPENAI_MODEL:'approved',WORKFORCE_OPENAI_API_KEY:'synthetic-key'};
const policy={model:'approved',inputMicrosPerMillion:1000000,outputMicrosPerMillion:1000000,maxRunTokens:500,maxRunMicros:500,maxCompanyDayTokens:500,maxCompanyDayMicros:500};
const request={companyId:A,runId:'run-1',callId:C,system:'private secret',prompt:'synthetic question',maxOutputTokens:20};

test('tenant provider reserves before dispatch, settles before delivery and refuses unauthorized or duplicate calls', {skip:!enabled}, async()=>{
 const scratch=await createScratchDatabase();
 const admin=new pg.Client({connectionString:scratch.url}),pool=new pg.Pool({connectionString:scratch.url,max:4});
 try{
  await admin.connect();
  await ensureRestrictedRole(admin);
  await admin.query('CREATE TABLE public.companies(id uuid PRIMARY KEY)');
  await admin.query('GRANT USAGE ON SCHEMA public TO desk_app');
  await admin.query('INSERT INTO public.companies(id) VALUES($1),($2)',[A,B]);
  await admin.query(readMigration('candidates/workforce_model_budget'));
  const receipt=(co,call)=>withTenant(pool,co,db=>inspectModelCallReceipt(db,co,'run-1',call),{appRole:'desk_app'});
  let calls=0,allow=true,revokeOnSend=false;
  const deps={pool,companyId:A,policy,authorize:async(co,run,call)=>{
   assert.equal(co,A);assert.equal(run,'run-1');assert.ok([C,D].includes(call));
   return allow;
  },redact:(co,value)=>{assert.equal(co,A);return value.replaceAll('secret','[redacted]');},
   async fetch(url,options){
    calls++;
    assert.equal(url,'https://api.openai.com/v1/chat/completions');
    const body=JSON.parse(options.body);
    assert.equal(body.messages[0].content,'private [redacted]');
    const pending=await admin.query('SELECT outcome,accounted_tokens::text AS tokens FROM public.workforce_model_budget WHERE company_id=$1 AND outcome IS NULL',[A]);
    assert.equal(pending.rows.length,1);
    assert.ok(Number(pending.rows[0].tokens)>20);
    const reserved=await receipt(A,revokeOnSend?D:C);
    assert.equal(reserved.reservationCount,1);
    assert.equal(reserved.settledCount,0);
    assert.equal(reserved.allRecordedUsage,null);
    assert.equal(reserved.providerCalls,null);
    if(revokeOnSend)allow=false;
    return Response.json({usage:{prompt_tokens:10,completion_tokens:4,total_tokens:14},choices:[{finish_reason:'stop',message:{content:'answer secret'}}]});
   }};
  assert.equal(createTenantModelProvider({...env,WORKFORCE_MODEL_ENABLED:'false'},deps),null);
  assert.equal(createTenantModelProvider({...env,WORKFORCE_OPENAI_MODEL:'unapproved'},deps),null);
  const provider=createTenantModelProvider(env,deps);
  assert.ok(provider);
  assert.deepEqual(await provider.complete({...request,companyId:B}),{ok:false,reason:'invalid_input'});
  allow=false;
  assert.deepEqual(await provider.complete(request),{ok:false,reason:'invalid_input'});
  assert.equal(calls,0);
  allow=true;
  assert.deepEqual(await provider.complete(request),{ok:true,text:'answer [redacted]',usage:{inputTokens:10,outputTokens:4,totalTokens:14}});
  const settled=await admin.query('SELECT outcome,accounted_micros::text AS micros FROM public.workforce_model_budget WHERE company_id=$1 AND call_id=$2',[A,C]);
  assert.deepEqual(settled.rows,[{outcome:'success',micros:'14'}]);
  const read=await receipt(A,C);
  assert.deepEqual(read.allRecordedUsage,{inputTokens:'10',outputTokens:'4',totalTokens:'14',pricedMicros:'14'});
  assert.equal(read.providerCalls,null);
  assert.equal(read.billedMicros,null);
  assert.equal(await receipt(B,C),null);
  await assert.rejects(withTenant(pool,B,db=>inspectModelCallReceipt(db,A,'run-1',C),{appRole:'desk_app'}),/tenant scope mismatch/);
  assert.deepEqual(await provider.complete(request),{ok:false,reason:'budget_exhausted'});
  const limited=createTenantModelProvider(env,{...deps,policy:{...policy,maxRunMicros:15}});
  assert.deepEqual(await limited.complete({...request,callId:D}),{ok:false,reason:'budget_exhausted'});
  assert.equal(calls,1);
  assert.equal(await receipt(A,D),null);
  revokeOnSend=true;
  assert.deepEqual(await provider.complete({...request,callId:D}),{ok:false,reason:'unavailable'});
  assert.equal(calls,2);
  assert.equal((await receipt(A,D)).allRecordedUsage.pricedMicros,'14');
  const final=await admin.query('SELECT company_id,outcome,accounted_tokens::text AS tokens FROM public.workforce_model_budget ORDER BY call_id');
  assert.deepEqual(final.rows,[{company_id:A,outcome:'success',tokens:'14'},{company_id:A,outcome:'success',tokens:'14'}]);
 }finally{await pool.end();await admin.end();await scratch.drop();}
});
