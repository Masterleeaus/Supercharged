import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedOverdueVersions,overdueRestorePayload,checkedOverdueRestore} from '../../client/src/lib/overdue-version-history.ts';
const companyId='11111111-1111-4111-8111-111111111111';
const current={companyId,taskId:'overdue-invoice-check',state:'paused',revision:4,version:'1.0.1',scheduleRegistered:false,timezone:null,at:'09:00',customerContact:false,rolloutEnabled:true,minimumCount:5};
const at='2026-12-17T00:00:00.000Z',latest={version:'1.0.1',minimumCount:5,createdAt:at},old={version:'1.0.0',minimumCount:1,createdAt:at};
const data={companyId,taskId:current.taskId,revision:4,currentVersion:current.version,versions:[latest,old]};
test('version evidence is bounded, scoped and tied to the observed head',()=>{
 assert.deepEqual(checkedOverdueVersions({data},current),[latest,old]);
 for(const patch of [{revision:5},{companyId:'22222222-2222-4222-8222-222222222222'},{versions:[old,latest]},{versions:[latest,latest]},{versions:[{...latest,minimumCount:6},old]}])assert.throws(()=>checkedOverdueVersions({data:{...data,...patch}},current));
});
test('restore is an explicit CAS and requires a new paused version',()=>{
 assert.deepEqual(overdueRestorePayload(old,current,current),{version:'1.0.0',expectedRevision:4,confirmed:true});
 assert.throws(()=>overdueRestorePayload(old,current,{...current,revision:5}));
 assert.throws(()=>overdueRestorePayload(old,{...current,state:'active'},{...current,state:'active'}));
 const restored={...current,minimumCount:1,version:'1.0.2',revision:5};
 assert.deepEqual(checkedOverdueRestore({data:restored},current,old),restored);
 for(const patch of [{version:'1.0.0'},{minimumCount:5},{state:'active'},{revision:6}])assert.throws(()=>checkedOverdueRestore({data:{...restored,...patch}},current,old));
});
