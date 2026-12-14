import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectVisitCompletionNotice} from '../../server/modules/business/visit-completion-notice.mjs';
const co='10000000-0000-4000-8000-000000000001',job='20000000-0000-4000-8000-000000000001',visit='30000000-0000-4000-8000-000000000001';
const row={companyId:co,workOrderId:job,id:visit,status:'completed',completedAt:new Date('2026-12-14T01:00:00Z'),transactionTime:new Date('2026-12-14T02:00:00Z'),evidencePresent:true};
function fixture(rows){
 const calls=[];
 return {calls,client:{async query(sql,params){calls.push({sql,params});return {rows};}}};
}
test('completed visit candidate is internal, minimal, stable and read-only',async()=>{
 const f=fixture([{...row,techNotes:'private',signerName:'private'}]);
 const a=await inspectVisitCompletionNotice(f.client,co,job,visit);
 const b=await inspectVisitCompletionNotice(f.client,co,job,visit);
 assert.deepEqual(a,b);
 assert.deepEqual(a,{kind:'visit.completed.internal',companyId:co,jobId:job,visitId:visit,completedAt:'2026-12-14T01:00:00.000Z',evidencePresent:true,effectKey:`visit.completed.internal:${co}:${visit}`});
 assert.ok(Object.isFrozen(a));
 assert.deepEqual(f.calls[0].params,[co,job,visit]);
 assert.match(f.calls[0].sql,/^SELECT/);
 assert.match(f.calls[0].sql,/s.company_id=v.company_id AND s.visit_id=v.id/);
 assert.match(f.calls[0].sql,/j.company_id=v.company_id AND j.id=v.work_order_id/);
 assert.match(f.calls[0].sql,/v.company_id=\$1 AND v.work_order_id=\$2 AND v.id=\$3 AND v.status='completed'/);
});
test('missing evidence is flagged without inventing job completion',async()=>{
 const f=fixture([{...row,evidencePresent:false}]);
 const a=await inspectVisitCompletionNotice(f.client,co,job,visit);
 assert.equal(a.evidencePresent,false);
 assert.equal(a.kind,'visit.completed.internal');
 assert.equal(a.effectKey,`visit.completed.internal:${co}:${visit}`);
 assert.equal('jobCompleted' in a,false);
});
test('absent candidate returns null and bad identity fails before query',async()=>{
 const f=fixture([]);
 assert.equal(await inspectVisitCompletionNotice(f.client,co,job,visit),null);
 await assert.rejects(inspectVisitCompletionNotice(f.client,'bad',job,visit),/Invalid record identity/);
 assert.equal(f.calls.length,1);
});
test('wrong tenant, parent, visit, state, evidence and clock fail closed',async()=>{
 for(const invalid of [{companyId:job},{workOrderId:co},{id:job},{status:'cancelled'},{evidencePresent:'true'},{completedAt:null},{completedAt:new Date(NaN)},{completedAt:new Date('2026-12-15')},{transactionTime:new Date(NaN)}]){
  await assert.rejects(inspectVisitCompletionNotice(fixture([{...row,...invalid}]).client,co,job,visit),/Invalid visit/);
 }
 await assert.rejects(inspectVisitCompletionNotice(fixture([row,row]).client,co,job,visit),/Invalid visit snapshot/);
});
