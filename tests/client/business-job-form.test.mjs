import test from 'node:test';
import assert from 'node:assert/strict';
import {jobPath,visitPath,assignmentPayload,visitInterval,visitStatusPayload,jobActions,visitActions} from '../../client/src/lib/business-job-form.ts';
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
test('paths and assignment validate canonical identifiers',()=>{
 assert.equal(jobPath(A,'visits'),'/api/desk/business/jobs/'+A+'/visits');
 assert.equal(visitPath(A,B,'assignment'),'/api/desk/business/jobs/'+A+'/visits/'+B+'/assignment');
 assert.deepEqual(assignmentPayload(' '+A+' '),{userId:A});
 assert.throws(()=>assignmentPayload('legacy-id'));
 assert.throws(()=>visitPath(A,'../status','status'));
});
test('visit intervals serialize exact instants and reject reversed or invalid times',()=>{
 assert.deepEqual(visitInterval('2027-01-01T09:00:00+11:00','2027-01-01T10:00:00+11:00'),{start:'2026-12-31T22:00:00.000Z',end:'2026-12-31T23:00:00.000Z'});
 assert.throws(()=>visitInterval('bad','2027-01-01'));
 assert.throws(()=>visitInterval('2027-01-02','2027-01-01'));
});
test('completion evidence is mandatory and only sent on completion',()=>{
 assert.deepEqual(visitStatusPayload('completed',' Cleaned '),{status:'completed',completionNote:'Cleaned'});
 assert.deepEqual(visitStatusPayload('arrived','ignored'),{status:'arrived'});
 assert.throws(()=>visitStatusPayload('completed',' '));
 assert.throws(()=>visitStatusPayload('completed','x'.repeat(4001)));
});
test('visit actions respect assignment and terminal state',()=>{
 assert.deepEqual(visitActions('draft',{status:'scheduled',assignedUserId:null}),['cancelled']);
 assert.deepEqual(visitActions('scheduled',{status:'scheduled',assignedUserId:A}),['arrived','cancelled']);
 assert.deepEqual(visitActions('draft',{status:'scheduled',assignedUserId:A}),['cancelled']);
 assert.deepEqual(visitActions('scheduled',{status:'in_progress',assignedUserId:A}),['cancelled']);
 assert.deepEqual(visitActions('in_progress',{status:'in_progress',assignedUserId:A}),['completed','cancelled']);
 assert.deepEqual(visitActions('completed',{status:'scheduled',assignedUserId:A}),[]);
});
test('job transitions require visits and complete list',()=>{
 const v=(status,assignedUserId=A)=>({status,assignedUserId});
 assert.deepEqual(jobActions('draft',[v('scheduled')]),['scheduled']);
 assert.deepEqual(jobActions('scheduled',[v('arrived')]),['in_progress']);
 assert.deepEqual(jobActions('in_progress',[v('completed'),v('cancelled')]),['completed','cancelled']);
 assert.deepEqual(jobActions('in_progress',[v('completed'),v('scheduled')]),[]);
 assert.deepEqual(jobActions('in_progress',[v('completed')],false),[]);
});
