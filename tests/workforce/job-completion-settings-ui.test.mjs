import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {checkedJobCompletionSettings,jobCompletionAction,jobCompletionChange,checkedJobCompletionChange,JOB_COMPLETION_SETTINGS_PATH,jobCompletionModeChange,checkedJobCompletionModeChange} from '../../client/src/lib/job-completion-settings.ts';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const data={companyId:A,taskId:'job-completion',state:'not_configured',revision:null,version:null,manualOnly:true,customerContact:false,automaticInvoice:false};
test('manual task settings use exact scope, canonical revision and explicit confirmation',()=>{
 const initial=checkedJobCompletionSettings({data},A);
 assert.equal(jobCompletionAction(initial),'activate');
 const change=jobCompletionChange(initial,initial);
 assert.deepEqual(change,{action:'activate',expectedRevision:null,confirmed:true});
 const active=checkedJobCompletionChange({data:{...data,state:'active',revision:2,version:'1.0.0'}},initial,change);
 assert.equal(jobCompletionAction(active),'pause');
 assert.throws(()=>jobCompletionChange(initial,active));
 assert.throws(()=>checkedJobCompletionChange({data:{...active,revision:3}},initial,change));
 for(const patch of [{companyId:B},{manualOnly:false},{customerContact:true},{automaticInvoice:true},{revision:1},{taskId:'other'}])assert.throws(()=>checkedJobCompletionSettings({data:{...data,...patch}},A));
 assert.equal(JOB_COMPLETION_SETTINGS_PATH,'/api/desk/business/smart-tasks/job-completion');
});
test('native Settings mounts Job Completion and writes only through explicit CAS controls',()=>{
 const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
 const settings=read('client/src/components/settings/SmartTaskSettings.tsx'),component=read('client/src/components/settings/JobCompletionSettings.tsx');
 assert.match(settings,/<JobCompletionSettings /);
 assert.match(component,/expectedCompanyId:companyId,expectedActorId:actorId/);
 assert.match(component,/const fresh=await read\(\),change=jobCompletionChange\(confirmation,fresh\)/);
 assert.match(component,/apiRequest\("PUT",JOB_COMPLETION_SETTINGS_PATH,change,scope\)/);
 assert.match(component,/href="\/app\/jobs"/);
 assert.doesNotMatch(component,/apiRequest\("POST"/);
});

test('automatic mode is separately confirmed and cannot activate without verified availability',()=>{
 const initial=checkedJobCompletionSettings({data:{...data,automaticAvailable:true}},A);
 assert.deepEqual(jobCompletionModeChange("automatic",initial,initial),{mode:"automatic",expectedRevision:null,confirmed:true});
 const configured=checkedJobCompletionModeChange({data:{...data,manualOnly:false,automaticAvailable:true,state:"draft",revision:2,version:"1.0.1"}},initial,"automatic");
 assert.equal(configured.manualOnly,false);
 assert.equal(jobCompletionAction(configured),"activate");
 assert.equal(jobCompletionAction({...configured,automaticAvailable:false}),null);
 assert.throws(()=>jobCompletionModeChange("automatic",initial,{...initial,automaticAvailable:false}));
 assert.throws(()=>checkedJobCompletionModeChange({data:{...configured,state:"active"}},initial,"automatic"));
 assert.throws(()=>jobCompletionModeChange("manual",{...configured,state:"active"},{...configured,state:"active"}));
 assert.throws(()=>checkedJobCompletionSettings({data:{...configured,version:"1.0.0"}},A));
});
