// Lead sources into one inbox (#358): origin attribution, the same customer linked across sources, the capture
// service used by the widget, and Google Business Profile polls stored once.
// Run: node --test --experimental-transform-types tests/connectors/lead-inbox.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLead, LEAD_ORIGINS } from '../../server/connectors/leads/lead-intake.ts';
import { createMemoryLeadInboxStore } from '../../server/connectors/leads/intake-lead-store.ts';
import { captureCanonicalLeads, captureLead, setLeadInbox } from '../../server/connectors/leads/lead-capture.ts';
import { pollGoogleBusinessProfile } from '../../server/connectors/leads/google-business-profile.ts';

const CO1 = '11111111-1111-4111-8111-111111111111';
const CO2 = '22222222-2222-4222-8222-222222222222';
const at = (m) => new Date(Date.UTC(2026, 11, 13, 1, m));

test('origin keeps marketplace attribution and only accepts known values', () => {
  const ok = normalizeLead('bridge', { name: 'Sam', email: 'sam@example.com', message: 'Bond clean', origin: 'Hipages' }, at(0));
  assert.equal(ok.ok, true);
  assert.equal(ok.lead.origin, 'hipages');
  const bad = normalizeLead('bridge', { name: 'Sam', email: 'sam@example.com', message: 'x', origin: 'my own words' }, at(0));
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.path === 'origin'));
  assert.ok(LEAD_ORIGINS.includes('airtasker') && LEAD_ORIGINS.includes('oneflare'));
});

test('the same customer from another source links to their first lead, and companies stay apart', async () => {
  const store = createMemoryLeadInboxStore();
  const first = await store.save(CO1, { source: 'widget', sourceRef: 'appt_1', name: 'Sam', email: 'sam@example.com', message: 'Booked', receivedAt: at(0).toISOString() });
  assert.equal(first.customerLeadId, null, 'the first lead has no earlier one');
  const second = await store.save(CO1, { source: 'bridge', sourceRef: 'zap-1', origin: 'hipages', name: 'Sam L', email: 'SAM@example.com'.toLowerCase(), message: 'Quote', receivedAt: at(5).toISOString() });
  assert.equal(second.customerLeadId, first.leadId);
  const third = await store.save(CO1, { source: 'google_business_profile', sourceRef: 'g-1', name: 'Sam', email: 'sam@example.com', message: 'Hi', receivedAt: at(9).toISOString() });
  assert.equal(third.customerLeadId, first.leadId, 'every later lead points at the first, not the one before');
  const elsewhere = await store.save(CO2, { source: 'widget', sourceRef: 'appt_9', name: 'Sam', email: 'sam@example.com', message: 'x', receivedAt: at(10).toISOString() });
  assert.equal(elsewhere.customerLeadId, null, 'another company never links to these');
  const repeat = await store.save(CO1, { source: 'bridge', sourceRef: 'zap-1', name: 'Sam L', email: 'sam@example.com', message: 'Quote', receivedAt: at(20).toISOString() });
  assert.deepEqual(repeat, { leadId: second.leadId, created: false, customerLeadId: first.leadId });
  const listed = await store.list(CO1, 10);
  assert.equal(listed.length, 3);
  assert.equal(listed[0].id, third.leadId, 'newest first');
});

test('captureLead does nothing until the inbox is wired, refuses bad enquiries and never throws', async () => {
  setLeadInbox(null);
  assert.deepEqual(await captureLead(CO1, 'widget', { name: 'Sam', phone: '0412 345 678', message: 'x' }), { status: 'unavailable' });

  const store = createMemoryLeadInboxStore();
  setLeadInbox(store);
  try {
    const saved = await captureLead(CO1, 'widget', { name: 'Sam', phone: '0412 345 678', message: 'Booked', sourceRef: 'appt_1', origin: 'website' }, at(0));
    assert.equal(saved.status, 'saved');
    assert.equal(saved.result.created, true);
    const again = await captureLead(CO1, 'widget', { name: 'Sam', phone: '0412 345 678', message: 'Booked', sourceRef: 'appt_1' }, at(1));
    assert.equal(again.result.created, false, 'the same booking is one lead');
    const invalid = await captureLead(CO1, 'widget', { name: '', message: 'x' });
    assert.equal(invalid.status, 'invalid');
    assert.ok(invalid.paths.includes('name'));
    assert.equal(store.all().length, 1);

    setLeadInbox({ save: async () => { throw new Error('db down'); }, list: async () => [] });
    assert.deepEqual(await captureLead(CO1, 'widget', { name: 'Sam', phone: '0412 345 678', message: 'x' }), { status: 'failed' });
  } finally {
    setLeadInbox(null);
  }
});

test('a Google Business Profile poll stores each enquiry once, and a repeated poll adds nothing', async () => {
  const store = createMemoryLeadInboxStore();
  setLeadInbox(store);
  try {
    const client = {
      listMessages: async () => [
        { id: 'm1', senderName: 'Alex', senderPhone: '0400 111 222', text: 'Can you quote a roof repair?', createdAt: at(0).toISOString() },
        { id: 'm2', senderName: 'Jo', senderEmail: 'jo@example.com', text: 'Gutters', createdAt: at(1).toISOString() },
      ],
      listReviews: async () => [],
      postReply: async () => { throw new Error('must not reply'); },
    };
    const poll = await pollGoogleBusinessProfile({ locationId: 'loc-1', sinceIso: at(0).toISOString(), receivedAt: at(2) }, { client });
    assert.equal(poll.ok, true);
    assert.deepEqual(await captureCanonicalLeads(CO1, poll.leads), { saved: 2, existing: 0, failed: 0, unavailable: false });
    assert.deepEqual(await captureCanonicalLeads(CO1, poll.leads), { saved: 0, existing: 2, failed: 0, unavailable: false });
    assert.ok(store.all().every((l) => l.source === 'google_business_profile'));
  } finally {
    setLeadInbox(null);
  }
  assert.equal((await captureCanonicalLeads(CO1, [])).unavailable, true);
});
