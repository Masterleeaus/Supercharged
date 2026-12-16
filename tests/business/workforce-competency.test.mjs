import test from 'node:test';
import assert from 'node:assert/strict';
import {readJobRequirements,setJobRequirement,readStaffCredentials,issueStaffCredential,revokeStaffCredential} from '../../server/workforce/courses/store/competency-store.mjs';
import {businessHandler} from '../../server/modules/business/business-http.mjs';
import {isUnchangedBusinessRow} from '../../server/modules/business/business-mutation-result.mjs';
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const co=uid(1),j=uid(2),staff=uid(3),id=uid(4),actor='reviewer';
const expiresAt=new Date('2031-01-01T00:00:00Z'),input={id,skillCode:'equipment-safety',evidenceRef:'review-101',expiresAt,attested:true};
const row={id,companyId:co,staffUserId:staff,skillCode:input.skillCode,evidenceRef:input.evidenceRef,verifiedBy:actor,expiresAt,revokedAt:null,state:'verified'};
function fake(responses){const calls=[];return {calls,async query(sql,args){calls.push({sql,args});assert.ok(responses.length,'unexpected SQL');return {rows:responses.shift()};}};}
test('job requirement uses scoped parent lock and revision-bound write',async()=>{
 const body={skillCode:'equipment-safety',required:true,expectedVersion:0},saved={skillCode:body.skillCode,required:true,version:1};
 const c=fake([[{id:j,status:'draft'}],[{assigned:false}],[],[{count:0}],[saved]]);
 assert.deepEqual(await setJobRequirement(c,co,j,body),{companyId:co,jobId:j,...saved});
 assert.match(c.calls[0].sql,/FOR UPDATE/);assert.deepEqual(c.calls[0].args,[co,j]);assert.match(c.calls[4].sql,/ON CONFLICT DO NOTHING/);
 const d=fake([[{id:j,status:'draft'}],[{assigned:false}],[saved]]);
 await assert.rejects(setJobRequirement(d,co,j,{...body,required:false,expectedVersion:2}),{status:409});
 const e=fake([[{id:j,status:'scheduled'}]]);
 await assert.rejects(setJobRequirement(e,co,j,body),{status:409});
 const f=fake([[{id:j,status:'draft'}],[{assigned:true}]]);
 await assert.rejects(setJobRequirement(f,co,j,body),{status:409});
});
test('requirement disable uses CAS and unchanged matching state has no effect',async()=>{
 const saved={skillCode:'equipment-safety',required:true,version:1},body={skillCode:saved.skillCode,required:false,expectedVersion:1};
 const c=fake([[{id:j,status:'draft'}],[{assigned:false}],[saved],[{...saved,required:false,version:2}]]);
 assert.equal((await setJobRequirement(c,co,j,body)).version,2);assert.match(c.calls.at(-1).sql,/AND version=\$5/);
 const noOp=await setJobRequirement(fake([[{id:j,status:'draft'}],[{assigned:false}],[saved]]),co,j,{...body,required:true});
 assert.equal(isUnchangedBusinessRow(noOp),true);
});
test('credential issuance requires explicit independent review and active tenant staff',async()=>{
 const c=fake([[],[{active:true}],[row]]);
 assert.deepEqual(await issueStaffCredential(c,co,staff,input,actor),row);
 assert.deepEqual(c.calls[2].args,[id,co,staff,input.skillCode,input.evidenceRef,actor,expiresAt]);
 for(const patch of [{attested:false},{evidenceRef:''},{skillCode:'Invalid'},{expiresAt:'bad'}]){
  const d=fake([]);await assert.rejects(issueStaffCredential(d,co,staff,{...input,...patch},actor),TypeError);assert.equal(d.calls.length,0);
 }
 await assert.rejects(issueStaffCredential(fake([]),co,staff,input,staff),TypeError);
 await assert.rejects(issueStaffCredential(fake([[],[{active:false}]]),co,staff,input,actor),{status:409});
});
test('same credential request retries without extra effect and conflicting evidence fails',async()=>{
 const c=fake([[row]]);
 const prior=await issueStaffCredential(c,co,staff,input,actor);
 assert.equal(isUnchangedBusinessRow(prior),true);assert.equal(c.calls.length,1);
 await assert.rejects(issueStaffCredential(fake([[row]]),co,staff,{...input,evidenceRef:'different'},actor),{status:409});
 const race=fake([[],[{active:true}],[],[row]]);
 assert.equal(isUnchangedBusinessRow(await issueStaffCredential(race,co,staff,input,actor)),true);
});
test('revocation uses scoped row lock and is one-way, replay-aware',async()=>{
 const revoked={...row,state:'revoked',revokedAt:new Date('2030-01-01'),revokedBy:actor};
 const c=fake([[row],[revoked]]);
 assert.equal((await revokeStaffCredential(c,co,staff,id,actor)).state,'revoked');
 assert.match(c.calls[0].sql,/FOR UPDATE/);assert.deepEqual(c.calls[1].args,[co,staff,id,actor]);
 assert.equal(isUnchangedBusinessRow(await revokeStaffCredential(fake([[revoked]]),co,staff,id,actor)),true);
 assert.equal(await revokeStaffCredential(fake([[row]]),co,uid(9),id,actor),null);
});
test('bounded read projections do not infer credentials from learner progress',async()=>{
 const a=fake([[{id:j,status:'draft'}],[]]);
 assert.deepEqual(await readJobRequirements(a,co,j),{companyId:co,jobId:j,jobStatus:'draft',rows:[]});
 const b=fake([[row]]);assert.deepEqual((await readStaffCredentials(b,co,staff,100)).rows,[row]);
 assert.match(b.calls[0].sql,/LIMIT 100 OFFSET/);assert.deepEqual(b.calls[0].args,[co,staff,100]);
 assert.equal(await readJobRequirements(fake([[]]),co,j),null);
 await assert.rejects(readStaffCredentials(fake([]),co,staff,1),TypeError);
});

test('canonical business HTTP maps competency refusal without disclosing credential details',async()=>{
 for(const role of ['owner','member']){
  const res={code:0,body:null,status(n){this.code=n;return this;},json(v){this.body=v;return this;}};
  const c=fake([[{role}]]);let ran=false;
  await businessHandler({transact:async(company,fn)=>{assert.equal(company,co);return fn(c);},parse:()=>({}),
   run:async()=>{ran=true;throw Object.assign(Error('Verified competency required for assignment or visit start'),{code:'23514'});},
   action:'business.visit.assign',resource:data=>data.id})({user:{id:actor,companyId:co}},res);
  assert.equal(res.code,role==='owner'?409:403);assert.equal(ran,role==='owner');assert.equal(c.calls.length,1);
  if(role==='owner')assert.equal(res.body.code,'STAFF_COMPETENCY_REQUIRED');
 }
});
