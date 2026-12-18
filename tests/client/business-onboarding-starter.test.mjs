import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { starterPath, starterServiceFields, starterCalendarDraft, firstSetupStep } from '../../client/src/lib/business-onboarding-starter.ts';
import { servicePayload } from '../../client/src/lib/business-service-form.ts';

const selection = { industry: 'cleaning', currency: 'AUD', timezone: 'Australia/Melbourne' };
const proposal = () => ({ data: { ...selection, version: 1, requiresConfirmation: true, taxRegistration: null, externalConsent: null,
  services: [{ name: 'Regular clean', currency: 'AUD', rateCents: null, pricingMode: null, durationMinutes: 120 }] } });
test('starter request is encoded and requires explicit valid selection', () => {
  assert.equal(starterPath(selection), '/api/desk/business/onboarding/starter?industry=cleaning&currency=AUD&timezone=Australia%2FMelbourne');
  for (const patch of [{ industry: 'unknown' }, { currency: '' }, { timezone: 'Unknown/Zone' }, { timezone: '+10:00' }]) assert.throws(() => starterPath({ ...selection, ...patch }));
});
test('suggestions prefill the existing service form but require a confirmed rate', () => {
  const [fields] = starterServiceFields(proposal(), selection);
  assert.equal(fields.name, 'Regular clean');
  assert.equal(fields.duration, '120');
  assert.equal(fields.currency, 'AUD');
  assert.equal(fields.rate, '');
  assert.throws(() => servicePayload(fields));
  assert.equal(servicePayload({ ...fields, rate: '85.50' }).rateCents, 8550);
});
test('editable starter drafts do not share state or change the verified proposal', () => {
  const response = proposal();
  Object.assign(response.data, { staffing: 'solo', hours: [{ day: 1, start: '07:30', end: '15:30' }] });
  const original = structuredClone(response);
  const [editedService] = starterServiceFields(response, selection);
  const editedCalendar = starterCalendarDraft(response, selection);
  const [otherService] = starterServiceFields(response, selection);
  const otherCalendar = starterCalendarDraft(response, selection);

  editedService.name = 'Edited service';
  editedService.rate = '85.50';
  const editedDay = editedCalendar.hours.find(row => row.day === 1);
  editedDay.start = '08:30';
  editedDay.enabled = false;

  assert.deepEqual(response, original);
  assert.equal(otherService.name, 'Regular clean');
  assert.equal(otherService.rate, '');
  assert.deepEqual(otherCalendar.hours.find(row => row.day === 1), {
    day: 1, enabled: true, start: '07:30', end: '15:30',
  });
});
test('reject stale, unconfirmed, mismatched or priced proposals', () => {
  for (const patch of [{ version: 2 }, { requiresConfirmation: false }, { currency: 'USD' }, { industry: 'trades' }, { timezone: 'UTC' },
    { taxRegistration: true }, { externalConsent: true }, { services: [] }]) {
    const response = proposal();
    Object.assign(response.data, patch);
    assert.throws(() => starterServiceFields(response, selection));
  }
  for (const patch of [{ rateCents: 0 }, { pricingMode: 'fixed' }, { currency: 'USD' }, { durationMinutes: 481 }]) {
    const response = proposal();
    Object.assign(response.data.services[0], patch);
    assert.throws(() => starterServiceFields(response, selection));
  }
});

test('first setup resumes from canonical records and never provisions on unknown reads',()=>{
  assert.equal(firstSetupStep(null,0),'checking');
  assert.equal(firstSetupStep(0,null),'checking');
  assert.equal(firstSetupStep(0,0),'service');
  assert.equal(firstSetupStep(0,1),'service');
  assert.equal(firstSetupStep(1,0),'calendar');
  assert.equal(firstSetupStep(1,1),'ready');
  assert.throws(()=>firstSetupStep(-1,0));
  assert.throws(()=>firstSetupStep(1,0.5));
});

test('uncertain save is independently latched and cleared only after successful scoped catalogue reads',()=>{
 const source=readFileSync(new URL('../../client/src/pages/BusinessServicesPage.tsx',import.meta.url),'utf8');
 assert.match(source,/onError:\(\)=>\{uncertain.current=true;setUncertainSave\(true\)/);
 assert.match(source,/const open=.*uncertain.current.*return;/);
 assert.match(source,/await Promise.all\(\[listServices\(true\),listServices\(false\)\]\);\s*checkScope\(\);[\s\S]*?uncertain.current=false;setUncertainSave\(false\)/);
 assert.match(source,/const result=await scopedRead<\{data:Service\}>\(servicePath\(draft.creationId\)\)/);
 assert.match(source,/catch\{setRecoveryError\("Catalogue reload could not be verified. Saving remains blocked."\)/);
});

test('verified starter timezone and hours reach the editable calendar without consent',()=>{
 const response=proposal();Object.assign(response.data,{staffing:'solo',hours:[{day:1,start:'07:30',end:'15:30'},{day:6,start:'09:00',end:'12:00'}]});
 const draft=starterCalendarDraft(response,selection);
 assert.equal(draft.timezone,selection.timezone);assert.deepEqual(draft.hours.filter(row=>row.enabled),[{day:1,enabled:true,start:'07:30',end:'15:30'},{day:6,enabled:true,start:'09:00',end:'12:00'}]);
 assert.equal(Object.hasOwn(draft,'confirmed'),false);
 for(const hours of [[{day:1,start:'17:00',end:'09:00'}],[{day:8,start:'09:00',end:'17:00'}],[{day:1,start:'09:00',end:'17:00'},{day:1,start:'08:00',end:'17:00'}]]){response.data.hours=hours;assert.throws(()=>starterCalendarDraft(response,selection));}
});
