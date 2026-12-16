import test from 'node:test';
import assert from 'node:assert/strict';
import {jobMutationRequest,verifyJobMutationReceipt,visitStatusPayload,visitInterval,assignmentPayload} from '../../client/src/lib/business-job-form.ts';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const companyId=id(1),jobId=id(2),visitId=id(3),userId=id(4),foreign=id(5);
const start='2026-12-16T00:00:00.000Z',end='2026-12-16T01:00:00.000Z';
const visit={id:visitId,companyId,workOrderId:jobId,status:'completed',techNotes:'Work done',completedAt:end};
const completion={kind:'visit-status',jobId,visitId,body:visitStatusPayload('completed',' Work done ')};
const verify=(value,op=completion)=>verifyJobMutationReceipt(value,companyId,op);
const refused=(value,op)=>assert.throws(()=>verify(value,op),/could not be confirmed/);
test('request and receipt use the same scoped completion operation',()=>{
 assert.deepEqual(jobMutationRequest(completion),{method:'PATCH',path:`/api/desk/business/jobs/${jobId}/visits/${visitId}/status`,body:{status:'completed',completionNote:'Work done'}});
 assert.doesNotThrow(()=>verify(visit));
 for(const techNotes of [null,'Different evidence','']) refused({...visit,techNotes});
});
test('same-company wrong job, visit, state or missing completion timestamp cannot confirm',()=>{
 for(const patch of [{companyId:foreign},{id:foreign},{workOrderId:foreign},{status:'in_progress'},{completedAt:null},{completedAt:'invalid'},{id:undefined}]) refused({...visit,...patch});
 for(const value of [null,{},[],true]) refused(value);
});
test('job transition binds exact identity, status and completion evidence timestamp',()=>{
 const op={kind:'job-status',jobId,body:{status:'completed'}};
 const row={id:jobId,companyId,status:'completed',completedAt:end};
 assert.deepEqual(jobMutationRequest(op),{method:'PATCH',path:`/api/desk/business/jobs/${jobId}/status`,body:op.body});
 assert.doesNotThrow(()=>verify(row,op));for(const patch of [{id:visitId},{status:'scheduled'},{completedAt:null}]) refused({...row,...patch},op);
});
test('assignment binds requested staff to scheduled visit',()=>{
 const op={kind:'visit-assignment',jobId,visitId,body:assignmentPayload(userId)};
 const row={...visit,status:'scheduled',assignedUserId:userId};
 assert.equal(jobMutationRequest(op).path,`/api/desk/business/jobs/${jobId}/visits/${visitId}/assignment`);
 assert.doesNotThrow(()=>verify(row,op));refused({...row,assignedUserId:foreign},op);refused({...row,status:'arrived'},op);
});
test('created visit must match canonical parent and submitted interval',()=>{
 const op={kind:'visit-create',jobId,body:visitInterval(start,end)};
 const row={...visit,status:'scheduled',scheduledStart:start,scheduledEnd:end};
 assert.deepEqual(jobMutationRequest(op),{method:'POST',path:`/api/desk/business/jobs/${jobId}/visits`,body:op.body});
 assert.doesNotThrow(()=>verify(row,op));assert.doesNotThrow(()=>verify({...row,scheduledStart:'2026-12-16T11:00:00+11:00'},op));
 for(const patch of [{workOrderId:foreign},{scheduledEnd:start},{scheduledStart:'invalid'},{status:'completed'}]) refused({...row,...patch},op);
});
test('arrival requires actual arrival time; cancellation does not invent evidence',()=>{
 const op={kind:'visit-status',jobId,visitId,body:visitStatusPayload('arrived')};
 assert.doesNotThrow(()=>verify({...visit,status:'arrived',arrivedAt:start},op));refused({...visit,status:'arrived',arrivedAt:null},op);
 const cancel={...op,body:visitStatusPayload('cancelled')};assert.doesNotThrow(()=>verify({...visit,status:'cancelled'},cancel));
});
