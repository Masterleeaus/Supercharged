import test from 'node:test';
import assert from 'node:assert/strict';
import { firstRunDraft, firstRunBlockers, firstRunRequest, firstRunScreens } from '../../client/src/lib/business-first-run-screens.ts';

const selection = { industry: 'cleaning', currency: 'AUD', timezone: 'Australia/Melbourne' };
const proposal = () => ({ data: { ...selection, version: 1, staffing: 'solo', requiresConfirmation: true, taxRegistration: null, externalConsent: null,
  services: [
    { name: 'Regular clean', currency: 'AUD', rateCents: null, pricingMode: null, durationMinutes: 120 },
    { name: 'Deep clean', currency: 'AUD', rateCents: null, pricingMode: null, durationMinutes: 180 },
  ],
  hours: [1, 2, 3, 4, 5].map(day => ({ day, start: '09:00', end: '17:00' })) } });

test('first run has at most three screens and no mandatory integration or AI key', () => {
  assert.ok(firstRunScreens.length >= 2 && firstRunScreens.length <= 3);
  const draft = firstRunDraft(proposal(), selection);
  assert.deepEqual(draft.screens, firstRunScreens);
  assert.deepEqual(draft.mandatoryIntegrations, []);
  assert.equal(draft.aiKeyRequired, false);
});

test('request path is the validated starter endpoint and invalid selections fail early', () => {
  assert.equal(firstRunRequest(selection), '/api/desk/business/onboarding/starter?industry=cleaning&currency=AUD&timezone=Australia%2FMelbourne');
  assert.throws(() => firstRunRequest({ ...selection, timezone: '+10:00' }));
});

test('suggested services come back with blank prices and the review blocks saving until each is priced', () => {
  const draft = firstRunDraft(proposal(), selection);
  assert.equal(draft.services.length, 2);
  assert.ok(draft.services.every(service => service.rate === ''));
  const blockers = firstRunBlockers(draft);
  assert.ok(blockers.includes('Confirm a price for Regular clean.'));
  assert.ok(blockers.includes('Confirm a price for Deep clean.'));
  draft.services.forEach(service => { service.rate = '90'; });
  assert.deepEqual(firstRunBlockers(draft), []);
});

test('defaults are editable copies and do not alias the proposal', () => {
  const response = proposal();
  const draft = firstRunDraft(response, selection);
  draft.services[0].name = 'Changed';
  draft.calendar.hours[0].start = '06:00';
  assert.equal(response.data.services[0].name, 'Regular clean');
  assert.equal(response.data.hours[0].start, '09:00');
});

test('blockers flag no working day, an empty name and inverted hours', () => {
  const draft = firstRunDraft(proposal(), selection);
  draft.services.forEach(service => { service.rate = '90'; });
  draft.calendar.hours.forEach(row => { row.enabled = false; });
  assert.ok(firstRunBlockers(draft).includes('Choose at least one working day.'));
  draft.calendar.hours[0].enabled = true;
  draft.calendar.hours[0].start = '18:00';
  draft.calendar.hours[0].end = '09:00';
  assert.ok(firstRunBlockers(draft).includes('Check working hours for day 1.'));
  draft.services[0].name = '  ';
  assert.ok(firstRunBlockers(draft).includes('Every service needs a name.'));
});
