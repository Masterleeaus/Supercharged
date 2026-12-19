import test from 'node:test';
import assert from 'node:assert/strict';
import {allRequiredCriteriaMet,summarizeCompletionCriteria,readCompletionCriteriaSummary} from '../../server/modules/business/completion-criteria.mjs';
const co='11111111-1111-4111-8111-111111111111',job='22222222-2222-4222-8222-222222222222';
// Adapted from donor completion-criteria.unit.test.ts: required items gate; optional and empty do not.
test('required checklist items gate completion; optional items do not',()=>{
 const criteria=[{required:true,completed:true},{required:true,completed:false},{required:false,completed:false}];
 assert.deepEqual(summarizeCompletionCriteria(criteria),{required:2,completed:1,outstanding:1,optional:1});
 assert.equal(allRequiredCriteriaMet(criteria),false);
 assert.equal(allRequiredCriteriaMet([criteria[0],criteria[2]]),true);
 assert.equal(allRequiredCriteriaMet([]),true);
 assert.ok(Object.isFrozen(summarizeCompletionCriteria([])));
});
test('malformed evidence is never coerced to a completed checklist',()=>{
 for(const bad of [undefined,null,{},[{required:true,completed:'false'}],[{required:'false',completed:true}],[null],[{required:true,completed:false},{}]])assert.throws(()=>allRequiredCriteriaMet(bad),/Completion snapshot|Invalid completion criterion/);
});
test('canonical tenant-pinned aggregate excludes cancelled visits and exposes counts only',async()=>{
 const calls=[];const db={async query(sql,params){calls.push({sql,params});return {rows:[{companyId:co,required:'2',completed:'1',optional:'3',note:'private'}]};}};
 assert.deepEqual(await readCompletionCriteriaSummary(db,co,job),{required:2,completed:1,outstanding:1,optional:3});
 assert.deepEqual(calls[0].params,[co,job]);
 assert.match(calls[0].sql,/current_setting\('app\.company_id',true\)/);
 assert.match(calls[0].sql,/v\.status<>'cancelled'/);
 assert.match(calls[0].sql,/c\.company_id=v\.company_id AND c\.visit_id=v\.id/);
 assert.match(calls[0].sql,/c\.disposition IN \('ok','monitor'\)/);
 assert.doesNotMatch(calls[0].sql,/\b(?:INSERT|UPDATE|DELETE)\b/);
});
test('aggregate rejects absent scope, foreign scope, unsafe counts and contradictory counts',async()=>{
 for(const rows of [[],[{companyId:job,required:'0',completed:'0',optional:'0'}],[{companyId:co,required:'1',completed:'2',optional:'0'}],[{companyId:co,required:'9007199254740992',completed:'0',optional:'0'}],[{companyId:co,required:'-1',completed:'0',optional:'0'}]]){
  await assert.rejects(readCompletionCriteriaSummary({async query(){return {rows};}},co,job),/Invalid completion criterion/);
 }
});
