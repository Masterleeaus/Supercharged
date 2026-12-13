// Contact consent store and the gates that read it (issue #553). No database, no network.
// Run: node --test --experimental-transform-types tests/modules/comms-consent-store.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createConsentStore,
  createInMemoryConsentPersistence,
  createInMemoryConsentStore,
  toConsentWrite,
  contactFromEvents,
} from '../../server/modules/comms/consent-store.ts';
import { createProductionPreSendGate } from '../../server/modules/comms/production-presend-gate.ts';
import { createSuppressionList } from '../../server/modules/comms/suppression.ts';
import { createEmailReminderSender } from '../../server/modules/chatbot/booking-providers/reminder-senders.ts';

const CO_A = '11111111-1111-4111-8111-111111111111';
const CO_B = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-13T02:00:00Z'); // 13:00 in Melbourne
const clock = () => NOW;
const noSettings = { getQuietHours: async () => ({ ok: true, settings: null }) };
const noAudit = async () => {};

function gateWith(consent, suppression = createSuppressionList()) {
  return createProductionPreSendGate({ write: noAudit, settings: noSettings, now: clock, consent, suppression });
}
const check = (gate, overrides = {}) =>
  gate.check({ companyId: CO_A, channel: 'email', address: 'ada@example.com', surface: 'reminder', actorId: 'system', ...overrides });

test('record then load: an email opt-in gives a contact that names the address', async () => {
  const store = createInMemoryConsentStore(clock);
  await store.record({ companyId: CO_A, channel: 'email', address: ' Ada@Example.COM', action: 'opt_in', source: 'contact', timezone: 'Australia/Melbourne' });
  const contact = await store.loadContact(CO_A, 'email', 'ada@example.com');
  assert.equal(contact.handles.email, 'ada@example.com');
  assert.equal(contact.timezone, 'Australia/Melbourne');
  assert.equal(contact.consents.length, 1);
  assert.equal(contact.consents[0].channel, 'email');
  assert.equal(contact.consents[0].action, 'opt_in');
});

test('no event means no contact', async () => {
  const store = createInMemoryConsentStore(clock);
  assert.equal(await store.loadContact(CO_A, 'email', 'nobody@example.com'), null);
});

test('consent is per company', async () => {
  const store = createInMemoryConsentStore(clock);
  await store.record({ companyId: CO_A, channel: 'email', address: 'ada@example.com', action: 'opt_in', source: 'contact' });
  assert.equal(await store.loadContact(CO_B, 'email', 'ada@example.com'), null);
});

test('an opt-in for one channel is not read for another', async () => {
  const store = createInMemoryConsentStore(clock);
  await store.record({ companyId: CO_A, channel: 'email', address: 'ada@example.com', action: 'opt_in', source: 'contact' });
  assert.equal(await store.loadContact(CO_A, 'sms', '+61400000001'), null);
});

test('validation: bad company, unknown channel, all-channel opt-in, bad address and bad source are refused', () => {
  const ok = { companyId: CO_A, channel: 'email', address: 'ada@example.com', action: 'opt_in', source: 'contact' };
  assert.throws(() => toConsentWrite({ ...ok, companyId: 'not-a-uuid' }, clock), TypeError);
  assert.throws(() => toConsentWrite({ ...ok, channel: 'fax' }, clock), TypeError);
  assert.throws(() => toConsentWrite({ ...ok, channel: 'all' }, clock), TypeError);
  assert.throws(() => toConsentWrite({ ...ok, address: 'not an email' }, clock), TypeError);
  assert.throws(() => toConsentWrite({ ...ok, source: 'scraped' }, clock), TypeError);
  assert.throws(() => toConsentWrite({ ...ok, action: 'maybe' }, clock), TypeError);
});

test('validation errors never echo the address', () => {
  try {
    toConsentWrite({ companyId: CO_A, channel: 'email', address: 'secret-person@@example', action: 'opt_in', source: 'contact' }, clock);
    assert.fail('expected a TypeError');
  } catch (error) {
    assert.equal(String(error.message).includes('secret-person'), false);
  }
});

test('an unknown timezone is dropped rather than stored', () => {
  const write = toConsentWrite({ companyId: CO_A, channel: 'email', address: 'ada@example.com', action: 'opt_in', source: 'contact', timezone: 'Mars/Olympus' }, clock);
  assert.equal(write.timezone, null);
  assert.equal(write.at.toISOString(), NOW.toISOString());
});

test('an all-channel opt-out is written once and read on every channel', async () => {
  const persistence = createInMemoryConsentPersistence();
  const store = createConsentStore({ persistence, now: clock });
  await store.record({ companyId: CO_A, channel: 'email', address: 'ada@example.com', action: 'opt_in', source: 'contact' });
  await store.record({ companyId: CO_A, channel: 'all', address: 'ada@example.com', action: 'opt_out', source: 'contact' });
  assert.equal(persistence.size(), 2);
  const contact = await store.loadContact(CO_A, 'email', 'ada@example.com');
  assert.deepEqual(contact.consents.map((c) => c.action), ['opt_in', 'opt_out']);
});

test('contactFromEvents takes the newest known timezone', () => {
  const contact = contactFromEvents('email', 'ada@example.com', [
    { channel: 'email', action: 'opt_in', source: 'contact', timezone: 'Europe/London', at: new Date('2026-01-01T00:00:00Z') },
    { channel: 'email', action: 'opt_in', source: 'staff', timezone: 'Australia/Melbourne', at: new Date('2026-06-01T00:00:00Z') },
    { channel: 'email', action: 'opt_in', source: 'system', timezone: null, at: new Date('2026-07-01T00:00:00Z') },
  ]);
  assert.equal(contact.timezone, 'Australia/Melbourne');
  assert.equal(contactFromEvents('email', 'ada@example.com', []), null);
});

test('gate: no consent store means every send is refused as no_consent', async () => {
  assert.deepEqual(await check(gateWith(undefined)), { allowed: false, reason: 'no_consent' });
});

test('gate: allowed after an email opt-in, refused after an opt-out', async () => {
  const store = createInMemoryConsentStore(clock);
  const gate = gateWith(store);
  assert.deepEqual(await check(gate), { allowed: false, reason: 'no_consent' });
  await store.record({ companyId: CO_A, channel: 'email', address: 'ada@example.com', action: 'opt_in', source: 'contact' });
  assert.deepEqual(await check(gate), { allowed: true });
  await store.record({ companyId: CO_A, channel: 'all', address: 'ada@example.com', action: 'opt_out', source: 'contact' });
  assert.deepEqual(await check(gate), { allowed: false, reason: 'opted_out' });
});

test('gate: suppression wins over consent', async () => {
  const store = createInMemoryConsentStore(clock);
  await store.record({ companyId: CO_A, channel: 'email', address: 'ada@example.com', action: 'opt_in', source: 'contact' });
  const suppression = createSuppressionList();
  suppression.suppress(CO_A, { channel: 'email', address: 'ada@example.com', reason: 'bounce_hard' });
  assert.deepEqual(await check(gateWith(store, suppression)), { allowed: false, reason: 'suppressed' });
});

test('gate: a consent store that throws fails closed', async () => {
  const broken = { record: async () => {}, loadContact: async () => { throw new Error('db down'); } };
  assert.deepEqual(await check(gateWith(broken)), { allowed: false, reason: 'gate_error' });
});

test('reminder email: sent with consent, not sent without it', async () => {
  const store = createInMemoryConsentStore(clock);
  const sent = [];
  const sender = createEmailReminderSender(async (message) => {
    sent.push(message.to);
    return { success: true, messageId: 'mail-1' };
  }, { gate: gateWith(store), gateSurface: 'reminder' });
  const request = { companyId: CO_A, appointmentId: 'appt-1', channel: 'email', recipient: 'ada@example.com', body: 'Reminder', idempotencyKey: 'appt-1:email:k' };

  const refused = await sender.send(request);
  assert.equal(refused.status, 'failed');
  assert.equal(refused.reason, 'gate_no_consent');
  assert.deepEqual(sent, []);

  await store.record({ companyId: CO_A, channel: 'email', address: 'ada@example.com', action: 'opt_in', source: 'contact' });
  const ok = await sender.send(request);
  assert.equal(ok.status, 'sent');
  assert.deepEqual(sent, ['ada@example.com']);
});
