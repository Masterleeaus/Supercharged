import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {checkedSimulation,checkedJobCompletionHistory} from '../../client/src/lib/smart-task-observability.ts';
const companyId='11111111-1111-4111-8111-111111111111';
test('simulation is scoped, revision checked and cannot claim actual effects',()=>{
 const data={companyId,taskId:'overdue-invoice-check',revision:2,minimumCount:5,overdueCount:4,existingToday:false,projection:'below_threshold',readOnly:true,customerContact:false,modelCalls:0};
 assert.equal(checkedSimulation({data},companyId,2).projection,'below_threshold');
 assert.equal(checkedSimulation({data:{...data,overdueCount:5,projection:'would_create_review'}},companyId,2).projection,'would_create_review');
 for(const patch of [{revision:3},{readOnly:false},{modelCalls:1},{customerContact:true},{minimumCount:0},{projection:'would_create_review'}])assert.throws(()=>checkedSimulation({data:{...data,...patch}},companyId,2));
});
test('job history rejects wrong outcome and invalid phase',()=>{
 const row={runRef:'a'.repeat(64),version:'1.0.0',phase:'completed',createdAt:'2026-12-17T00:00:00.000Z',updatedAt:'2026-12-17T00:00:00.000Z'};
 const data={companyId,taskId:'job-completion',runs:[row]};
 assert.deepEqual(checkedJobCompletionHistory({data},companyId),[row]);
 assert.throws(()=>checkedJobCompletionHistory({data:{...data,taskId:'overdue-invoice-check'}},companyId));
 assert.throws(()=>checkedJobCompletionHistory({data:{...data,runs:[{...row,phase:'done'}]}},companyId));
});
test('both evidence components are mounted in existing Settings and are read only',()=>{
 const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
 assert.match(read('client/src/components/settings/SmartTaskSettings.tsx'),/<SmartTaskSimulation /);
 assert.match(read('client/src/components/settings/JobCompletionSettings.tsx'),/<JobCompletionHistory /);
 assert.doesNotMatch(read('client/src/components/settings/SmartTaskSimulation.tsx'),/apiRequest\("(POST|PUT|PATCH|DELETE)"/);
});
