import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkedOverdueTask, checkedOverdueChange, nextOverdueAction, overdueChangePayload, OVERDUE_TASK_PATH, checkedOverduePreview, OVERDUE_PREVIEW_PATH, checkedOverdueHistory, OVERDUE_HISTORY_PATH, overdueRunLabel } from '../../client/src/lib/overdue-task-settings.ts';
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const unconfigured={companyId:A,taskId:'overdue-invoice-check',state:'not_configured',revision:null,version:null,scheduleRegistered:false,timezone:null,at:'09:00',customerContact:false,rolloutEnabled:true};
const active={...unconfigured,state:'active',revision:2,version:'1.0.0',scheduleRegistered:true,timezone:'Australia/Melbourne'};
const paused={...active,state:'paused',revision:3,scheduleRegistered:false,timezone:null};
const parse=v=>checkedOverdueTask({data:v},A);
test('owner confirmation produces exact revision payload and never tenant or action override',()=>{
 const start=parse(unconfigured);
 assert.equal(nextOverdueAction(start),'activate');
 assert.deepEqual(overdueChangePayload(start,parse(unconfigured)),{action:'activate',expectedRevision:null,confirmed:true});
 const current=parse(active);
 assert.deepEqual(overdueChangePayload(current,parse(active)),{action:'pause',expectedRevision:2});
 assert.deepEqual(overdueChangePayload(parse(paused),parse(paused)),{action:'activate',expectedRevision:3,confirmed:true});
 assert.equal(OVERDUE_TASK_PATH,'/api/desk/business/smart-tasks/overdue-invoice-check');
});
test('rollout disabled never enables new task but still allows pause',()=>{
 assert.equal(nextOverdueAction(parse({...unconfigured,rolloutEnabled:false})),null);
 const blocked=parse({...active,rolloutEnabled:false});
 assert.equal(nextOverdueAction(blocked),'pause');
 assert.deepEqual(overdueChangePayload(blocked,blocked),{action:'pause',expectedRevision:2});
 const partial=parse({...active,scheduleRegistered:false,timezone:null});
 assert.equal(nextOverdueAction(partial),'pause');
 assert.equal(nextOverdueAction(parse({...paused,state:'cancelled'})),null);
});
test('cross-tenant, malformed revision, wrong task and contradictory schedule evidence fail closed',()=>{
 for(const patch of [
  {companyId:B},{taskId:'anything-else'},{revision:0},{revision:2.5},{revision:2147483647},{version:'2.0.0'},
  {state:'unknown'},{customerContact:true},{rolloutEnabled:1},{at:'12:00'},{timezone:'Invalid/Timezone'},
  {state:'paused'},{scheduleRegistered:false},{timezone:null},
 ])assert.throws(()=>parse({...active,...patch}),/could not be verified/);
 assert.throws(()=>parse({...unconfigured,revision:1}),/could not be verified/);
 assert.throws(()=>checkedOverdueTask({data:active},'invalid'),/could not be verified/);
});
test('stale confirmation cannot silently switch revision, rollout or company',()=>{
 const original=parse(active);
 for(const updated of [parse({...active,revision:4}),parse({...active,rolloutEnabled:false}),parse(paused),checkedOverdueTask({data:{...active,companyId:B}},B)]){
   assert.throws(()=>overdueChangePayload(original,updated),/could not be verified/);
 }
});
test('mutation responses require correct revision and scheduled outcome before success',()=>{
 const start=parse(unconfigured),activate=overdueChangePayload(start,start);
 assert.deepEqual(checkedOverdueChange({data:active},start,activate),parse(active));
 assert.throws(()=>checkedOverdueChange({data:{...active,revision:3}},start,activate),/could not be verified/);
 assert.throws(()=>checkedOverdueChange({data:{...active,scheduleRegistered:false,timezone:null}},start,activate),/could not be verified/);
 const current=parse(active),pause=overdueChangePayload(current,current);
 assert.deepEqual(checkedOverdueChange({data:paused},current,pause),parse(paused));
 assert.throws(()=>checkedOverdueChange({data:{...paused,companyId:B}},current,pause),/could not be verified/);
 assert.throws(()=>checkedOverdueChange({data:active},current,pause),/could not be verified/);
});
test('existing settings tab mounts the scoped outcome and checks confirmation at request boundary',()=>{
 const page=readFileSync(new URL('../../client/src/pages/Settings.tsx',import.meta.url),'utf8');
 const card=readFileSync(new URL('../../client/src/components/settings/SmartTaskSettings.tsx',import.meta.url),'utf8');
 assert.match(page,/<TabsTrigger value="smart-tasks"/);
 assert.match(page,/<TabsContent value="smart-tasks"[\s\S]*?<SmartTaskSettings \/>/);
 assert.match(card,/expectedCompanyId:companyId,expectedActorId:actorId/);
 assert.match(card,/const fresh=await read\(\);\s+const body=overdueChangePayload\(confirmation,fresh\)/);
 assert.match(card,/checkedOverdueChange\(payload,fresh,body\)/);
 assert.match(card,/key=\{active.id\+":"\+actorId\}/);
 assert.doesNotMatch(card,/window\.(confirm|alert)\(/);
});

test('request preview is scoped and never carries execution authority',()=>{
 const data={companyId:A,kind:'matched',settings:active,objective:'Review overdue invoices.',steps:[{description:'Read overdue invoices.',approvalRequired:false}],requiresConfirmation:true};
 assert.equal(checkedOverduePreview({data},A).kind,'matched');
 assert.deepEqual(checkedOverduePreview({data:{companyId:A,kind:'unsupported'}},A),{kind:'unsupported'});
 for(const patch of [{companyId:B},{requiresConfirmation:false},{settings:{...active,companyId:B}},{steps:[{description:'x',approvalRequired:'false'}]}])assert.throws(()=>checkedOverduePreview({data:{...data,...patch}},A));
 assert.equal(OVERDUE_PREVIEW_PATH,OVERDUE_TASK_PATH+'/preview');
});

test('real run history is tenant-bound, bounded and reports uncertain effects without retry',()=>{
 const row={runRef:'a'.repeat(64),version:'1.0.0',phase:'uncertain',createdAt:'2026-12-16T09:00:00.000Z',updatedAt:'2026-12-16T09:01:00.000Z'};
 const data={companyId:A,taskId:'overdue-invoice-check',runs:[row]};
 assert.deepEqual(checkedOverdueHistory({data},A),[row]);
 assert.equal(OVERDUE_HISTORY_PATH,OVERDUE_TASK_PATH+'/history');
 assert.match(overdueRunLabel.uncertain,/check recorded effects/i);
 for(const patch of [{companyId:B},{taskId:'other'},{runs:[row,row]},{runs:[{...row,phase:'success'}]},{runs:[{...row,updatedAt:'bad'}]},{runs:[{...row,createdAt:'2026-12-17T09:00:00.000Z'}]}])assert.throws(()=>checkedOverdueHistory({data:{...data,...patch}},A));
});
