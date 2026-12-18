import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gateRemindersByActivation,buildChatbotWorkerServices,REMINDER_BOOT_LEAD_MINUTES} from '../../server/modules/chatbot/workers/boot.ts';
import {getTemplate} from '../../server/workforce/smart-tasks/templates.ts';
import {isBookingReminderActive,createBookingReminderSettings,BOOKING_REMINDER_TASK} from '../../server/workforce/smart-tasks/booking-reminder-settings.ts';
import {checkedBookingReminder,bookingReminderAction,bookingReminderChange,checkedBookingReminderChange,leadTimeLabel,BOOKING_REMINDER_PATH} from '../../client/src/lib/booking-reminder-settings.ts';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');

test('reminders run for a company only while its activation reads true',async()=>{
 const calls=[];const active=new Set([A]);
 const gated=gateRemindersByActivation({async runDue(co){calls.push(co);return {due:2,sent:1,failed:0,skipped:1};}},async co=>active.has(co));
 assert.deepEqual(await gated.runDue(A),{due:2,sent:1,failed:0,skipped:1});
 assert.deepEqual(await gated.runDue(B),{due:0,sent:0,failed:0,skipped:0});
 active.delete(A);
 assert.deepEqual(await gated.runDue(A),{due:0,sent:0,failed:0,skipped:0});
 assert.deepEqual(calls,[A]);
 // Anything but a literal true is off.
 const loose=gateRemindersByActivation({async runDue(){throw Error('must not run');}},async()=>'yes');
 assert.deepEqual(await loose.runDue(A),{due:0,sent:0,failed:0,skipped:0});
});

test('reminders are not built without the per-company activation check',()=>{
 const warnings=[];
 const logger={info(){},warn(event){warnings.push(event);},error(){}};
 const env={CHATBOT_WORKERS_ENABLED:'true',CHATBOT_REMINDERS_ENABLED:'true'};
 const gate={async check(){return {allowed:false};}};
 const services=buildChatbotWorkerServices({db:{},env,logger,reminderGate:gate});
 assert.equal(services.reminders,undefined);
 assert.ok(warnings.includes('workers.reminders_activation_unavailable'));
});

test('activation is read from the shipped template and fails closed',async()=>{
 const template=getTemplate(BOOKING_REMINDER_TASK);
 assert.equal(template.trigger.event,'booking.created');
 assert.deepEqual(template.steps.map(s=>s.action),['reminders.schedule']);
 const broken={connect(){throw Error('database down');}};
 assert.equal(await isBookingReminderActive(broken,A),false);
 assert.equal(await isBookingReminderActive(broken,'not-a-company'),false);
 const deps={pool:broken,delivery:{channel:'email',leadMinutes:1440},available:()=>true};
 assert.throws(()=>createBookingReminderSettings({companyId:'x',actorUserId:'u'},deps),/invalid/);
 const settings=createBookingReminderSettings({companyId:A,actorUserId:'owner'},deps);
 for(const bad of [null,{action:'activate',expectedRevision:null},{action:'activate',expectedRevision:null,confirmed:false},
  {action:'pause',expectedRevision:null,confirmed:true},{action:'send',expectedRevision:null,confirmed:true},
  {action:'activate',expectedRevision:0,confirmed:true},Object.assign(Object.create({x:1}),{action:'activate',expectedRevision:null,confirmed:true})])
  assert.throws(()=>settings.change(bad),/invalid/);
});

test('client settings check scope, delivery facts and revision',()=>{
 const data={companyId:A,taskId:'booking-confirmation-reminder',state:'not_configured',revision:null,version:null,available:true,channel:'email',leadMinutes:1440,consentChecked:true,quietHoursChecked:true,oncePerBooking:true};
 const initial=checkedBookingReminder({data},A);
 assert.equal(bookingReminderAction(initial),'activate');
 const change=bookingReminderChange(initial,initial);
 assert.deepEqual(change,{action:'activate',expectedRevision:null,confirmed:true});
 const active=checkedBookingReminderChange({data:{...data,state:'active',revision:2,version:'1.0.0'}},initial,change);
 assert.equal(bookingReminderAction(active),'pause');
 assert.throws(()=>bookingReminderChange(initial,active));
 assert.throws(()=>checkedBookingReminderChange({data:{...data,state:'active',revision:3,version:'1.0.0'}},initial,change));
 for(const patch of [{companyId:B},{taskId:'other'},{channel:'sms'},{consentChecked:false},{quietHoursChecked:false},{oncePerBooking:false},{leadMinutes:0},{available:'yes'},{revision:1}])
  assert.throws(()=>checkedBookingReminder({data:{...data,...patch}},A));
 assert.equal(leadTimeLabel(1440),'about 24 hours');
 assert.equal(leadTimeLabel(REMINDER_BOOT_LEAD_MINUTES),'about 24 hours');
 assert.equal(leadTimeLabel(90),'about 90 minutes');
 assert.equal(BOOKING_REMINDER_PATH,'/api/desk/business/smart-tasks/booking-reminder');
});

test('Settings mounts the booking reminder card and the server wires the switch into the workers',()=>{
 const settings=read('client/src/components/settings/SmartTaskSettings.tsx'),card=read('client/src/components/settings/BookingReminderSettings.tsx');
 assert.match(settings,/<BookingReminderSettings /);
 assert.match(card,/expectedCompanyId:companyId,expectedActorId:actorId/);
 assert.match(card,/const fresh=await read\(\),change=bookingReminderChange\(confirmation,fresh\)/);
 assert.match(card,/apiRequest\("PUT",BOOKING_REMINDER_PATH,change,scope\)/);
 assert.match(card,/opted out/);assert.match(card,/quiet hours/);
 assert.doesNotMatch(card,/apiRequest\("POST"/);
 const wiring=read('server/routes/core/chatbot-wiring-routes.ts');
 assert.match(wiring,/reminderActivation \}\);/);
 assert.match(wiring,/registerBookingReminderSettingsRoutes\(app,/);
 assert.match(wiring,/leadMinutes: REMINDER_BOOT_LEAD_MINUTES/);
});
