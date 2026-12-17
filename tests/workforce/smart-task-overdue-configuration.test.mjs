import test from 'node:test';
import assert from 'node:assert/strict';
import {overdueDefinition,overdueMinimum,exactOverdueMinimum,parseOverdueModelOutput,nextOverdueVersion} from '../../server/workforce/smart-tasks/overdue-configuration.ts';
import {getTemplate} from '../../server/workforce/smart-tasks/templates.ts';
import {checkedOverduePreview,checkedOverdueConfiguration,overdueConfigurationPayload} from '../../client/src/lib/overdue-task-settings.ts';
test('only the bounded count condition can vary from the executable canonical definition',()=>{
 assert.deepEqual(overdueDefinition('1.0.0',1),getTemplate('overdue-invoice-check'));
 const d=overdueDefinition('1.0.1',5);
 assert.equal(overdueMinimum(d),5);
 assert.equal(d.steps[1].when[0].value,4);
 assert.equal(overdueMinimum({...d,trigger:{type:'manual'}}),null);
 assert.equal(overdueMinimum({...d,steps:[...d.steps,{id:'send',kind:'action',action:'messages.send'}]}),null);
 assert.throws(()=>overdueDefinition('1.0.0',5));
 assert.throws(()=>overdueDefinition('1.0.1',0));
 assert.equal(nextOverdueVersion('1.0.1'),'1.0.2');
});
test('deterministic and bounded AI parser never accept arbitrary actions or hidden fields',()=>{
 assert.equal(exactOverdueMinimum('Only review when at least 5 overdue invoices'),5);
 assert.equal(exactOverdueMinimum('Only review when at least 5 overdue invoices and send emails'),null);
 assert.equal(parseOverdueModelOutput('{"minimumCount":6}'),6);
 for(const input of ['{"minimumCount":5,"action":"messages.send"}','{"minimumCount":0}','{"minimumCount":1001}','{"minimumCount":null}','not json'])assert.equal(parseOverdueModelOutput(input),null);
});
test('client binds proposed condition to the exact saved revision and paused state',()=>{
 const companyId='11111111-1111-4111-8111-111111111111';
 const settings={companyId,taskId:'overdue-invoice-check',state:'paused',revision:3,version:'1.0.0',scheduleRegistered:false,timezone:null,at:'09:00',customerContact:false,rolloutEnabled:true,minimumCount:1};
 const p=checkedOverduePreview({data:{companyId,kind:'custom',minimumCount:5,source:'deterministic',settings,objective:'Review overdue invoices',steps:[{description:'Read overdue invoices',approvalRequired:false}],requiresConfirmation:true}},companyId);
 assert.deepEqual(overdueConfigurationPayload(p,p.settings),{minimumCount:5,expectedRevision:3,confirmed:true});
 assert.throws(()=>overdueConfigurationPayload(p,{...p.settings,revision:4}));
 assert.throws(()=>overdueConfigurationPayload(p,{...p.settings,state:'active'}));
 assert.equal(checkedOverdueConfiguration({data:{...settings,minimumCount:5,revision:4,version:'1.0.1'}},p.settings,5).minimumCount,5);
});
