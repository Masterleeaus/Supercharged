import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 COMMITTED_TRANSITION_KINDS, deriveCommittedTransitions as derive, semanticEffectKey, transitionEffectKey, checkTransitionFresh,
} from '../../server/modules/business/committed-transition.mjs';
import {unchangedBusinessRow} from '../../server/modules/business/business-mutation-result.mjs';
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = uuid(1), B = uuid(2), J = uuid(3), I = uuid(4), Q = uuid(5);
const job = (status, more = {}) => ({id: J, companyId: A, status, title: 'Customer name stays out', ...more});
const invoice = (status, paidCents, totalCents = 1000) => ({id: I, companyId: A, status, paidCents, totalCents, currency: 'AUD'});
const booking = (status, version, startsAt = '2027-01-04T09:00:00Z') => ({id: 'appt_1', companyId: A, status, version, startsAt, customerEmail: 'x@example.test'});
const kinds = list => list.map(t => t.kind);

test('typed kind comes from committed state, not from the audit action name', () => {
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'job', before: job('draft'), after: job('scheduled')})), ['job.scheduled']);
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'job', before: job('scheduled'), after: job('in_progress')})), ['job.started']);
 const [done] = derive({companyId: A, recordKind: 'job', before: job('in_progress'), after: job('completed')});
 assert.deepEqual(done, {companyId: A, recordKind: 'job', recordId: J, kind: 'job.completed', from: 'in_progress', to: 'completed', version: null, occurrence: 'job.completed'});
 assert.ok(Object.isFrozen(done));
 assert.equal(JSON.stringify(done).includes('Customer'), false, 'references only, no record content');
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'quote', before: {id: Q, companyId: A, status: 'sent'}, after: {id: Q, companyId: A, status: 'approved'}})), ['quote.approved']);
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'visit', before: {id: J, companyId: A, status: 'in_progress'}, after: {id: J, companyId: A, status: 'completed'}})), ['visit.completed']);
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'job', after: job('draft')})), ['job.created']);
});

test('partial payment is not full payment; zero invoice issue is issued and paid', () => {
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'invoice', before: invoice('draft', 0), after: invoice('sent', 0)})), ['invoice.issued']);
 const partial = derive({companyId: A, recordKind: 'invoice', before: invoice('sent', 0), after: invoice('partial', 400)});
 assert.deepEqual(kinds(partial), ['invoice.payment_recorded']);
 assert.equal(partial[0].occurrence, 'invoice.payment_recorded@paid:400');
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'invoice', before: invoice('partial', 400), after: invoice('paid', 1000)})), ['invoice.payment_recorded', 'invoice.paid']);
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'invoice', before: invoice('draft', 0, 0), after: invoice('paid', 0, 0)})), ['invoice.issued', 'invoice.paid']);
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'invoice', before: invoice('sent', 0), after: invoice('overdue', 0)})), ['invoice.overdue']);
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'invoice', before: invoice('draft', 0), after: invoice('void', 0)})), ['invoice.voided']);
 // A balance can only rise; an issued total is fixed; invoices start as drafts.
 assert.throws(() => derive({companyId: A, recordKind: 'invoice', before: invoice('partial', 400), after: invoice('sent', 0)}), /Invalid committed transition/);
 assert.throws(() => derive({companyId: A, recordKind: 'invoice', before: invoice('sent', 0), after: invoice('sent', 0, 900)}), /Invalid committed transition/);
 assert.throws(() => derive({companyId: A, recordKind: 'invoice', after: invoice('sent', 0)}), /Invalid committed transition/);
});

test('no-op, unchanged replay and identical rows produce no transition', () => {
 assert.deepEqual(derive({companyId: A, recordKind: 'job', before: job('completed'), after: unchangedBusinessRow(job('completed'))}), []);
 assert.deepEqual(derive({companyId: A, recordKind: 'job', after: unchangedBusinessRow(job('draft'))}), [], 'creation replay');
 assert.deepEqual(derive({companyId: A, recordKind: 'job', before: job('scheduled'), after: job('scheduled')}), []);
 assert.deepEqual(derive({companyId: A, recordKind: 'job', before: job('draft'), after: job('draft', {title: 'renamed'})}), []);
 assert.deepEqual(derive({companyId: A, recordKind: 'invoice', before: invoice('sent', 0), after: invoice('partial', 0)}), [], 'no new money, no payment event');
});

test('tenant, record and status are verified; client-asserted rows from another company are refused', () => {
 for (const bad of [
  {companyId: B, recordKind: 'job', before: job('in_progress'), after: job('completed')},
  {companyId: A, recordKind: 'job', before: job('in_progress', {companyId: B}), after: job('completed')},
  {companyId: A, recordKind: 'job', before: job('in_progress', {id: Q}), after: job('completed')},
  {companyId: A, recordKind: 'job', before: job('in_progress'), after: job('done')},
  {companyId: A, recordKind: 'payment', after: job('completed')},
  {companyId: 'not-a-company', recordKind: 'job', after: job('draft')},
  {companyId: A, recordKind: 'job', after: null},
 ]) assert.throws(() => derive(bad), /Invalid committed transition/);
});

test('bookings use version as the occurrence and detect moves', () => {
 const [created] = derive({companyId: A, recordKind: 'booking', after: booking('confirmed', 1)});
 assert.equal(created.occurrence, 'booking.created@v1');
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'booking', before: booking('confirmed', 1), after: booking('confirmed', 2, '2027-01-05T09:00:00Z')})), ['booking.rescheduled']);
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'booking', before: booking('waitlisted', 1), after: booking('confirmed', 2)})), ['booking.confirmed']);
 assert.deepEqual(kinds(derive({companyId: A, recordKind: 'booking', before: booking('confirmed', 2), after: booking('cancelled', 3)})), ['booking.cancelled']);
 // A changed booking without a new version, a version that went backwards, or no version at all is refused.
 assert.throws(() => derive({companyId: A, recordKind: 'booking', before: booking('confirmed', 2), after: booking('cancelled', 2)}), /Invalid/);
 assert.throws(() => derive({companyId: A, recordKind: 'booking', before: booking('confirmed', 3), after: booking('confirmed', 2)}), /Invalid/);
 assert.throws(() => derive({companyId: A, recordKind: 'booking', after: booking('confirmed', null)}), /Invalid/);
 assert.ok(!JSON.stringify(created).includes('example.test'));
});

test('semantic effect key ignores task, version, run and attempt but separates company, record, effect and occurrence', () => {
 const [done] = derive({companyId: A, recordKind: 'job', before: job('in_progress'), after: job('completed')});
 const key = transitionEffectKey(done, 'job_completion.invoice_review');
 assert.match(key, /^[0-9a-f]{64}$/);
 const base = {companyId: A, recordKind: 'job', recordId: J, effect: 'job_completion.invoice_review', occurrence: 'job.completed'};
 assert.equal(semanticEffectKey(base), key);
 for (const noise of [{taskId: 'job-completion', taskVersion: '1.0.0'}, {taskId: 'other-template', taskVersion: '2.3.0'}, {runKey: 'f'.repeat(64), attempt: 4}])
  assert.equal(semanticEffectKey({...base, ...noise}), key);
 assert.equal(semanticEffectKey({...base, companyId: A.toUpperCase()}), key);
 const distinct = new Set([key, semanticEffectKey({...base, companyId: B}), semanticEffectKey({...base, recordId: Q}),
  semanticEffectKey({...base, effect: 'job_completion.customer_notice'}), semanticEffectKey({...base, occurrence: 'job.cancelled'}),
  semanticEffectKey({...base, recordKind: 'visit'})]);
 assert.equal(distinct.size, 6);
 // Two partial payments are two occurrences; a retry of the same payment is the same one.
 const p1 = derive({companyId: A, recordKind: 'invoice', before: invoice('sent', 0), after: invoice('partial', 400)})[0];
 const p2 = derive({companyId: A, recordKind: 'invoice', before: invoice('partial', 400), after: invoice('partial', 700)})[0];
 const p1Retry = derive({companyId: A, recordKind: 'invoice', before: invoice('sent', 0), after: invoice('partial', 400)})[0];
 assert.notEqual(transitionEffectKey(p1, 'receipt.notice'), transitionEffectKey(p2, 'receipt.notice'));
 assert.equal(transitionEffectKey(p1, 'receipt.notice'), transitionEffectKey(p1Retry, 'receipt.notice'));
 for (const bad of [{...base, effect: 'Bad Effect'}, {...base, effect: ''}, {...base, occurrence: ''}, {...base, recordKind: 'customer'}, {...base, recordId: '../x'}, {...base, companyId: 'x'}])
  assert.throws(() => semanticEffectKey(bad), /Invalid committed transition/);
 assert.throws(() => transitionEffectKey({...done, kind: 'job.finished'}, 'x'), /Invalid committed transition/);
});

test('fresh-state check suppresses obsolete actions and denies another company', () => {
 const [done] = derive({companyId: A, recordKind: 'job', before: job('in_progress'), after: job('completed')});
 assert.equal(checkTransitionFresh(done, job('completed')), 'current');
 assert.equal(checkTransitionFresh(done, null), 'missing');
 assert.equal(checkTransitionFresh(done, job('completed', {companyId: B})), 'missing', 'a row read under another tenant is never current');
 assert.equal(checkTransitionFresh(done, job('completed', {id: Q})), 'missing');
 const [approved] = derive({companyId: A, recordKind: 'quote', before: {id: Q, companyId: A, status: 'sent'}, after: {id: Q, companyId: A, status: 'approved'}});
 assert.equal(checkTransitionFresh(approved, {id: Q, companyId: A, status: 'approved'}), 'current');
 const [sent] = derive({companyId: A, recordKind: 'quote', before: {id: Q, companyId: A, status: 'draft'}, after: {id: Q, companyId: A, status: 'sent'}});
 assert.equal(checkTransitionFresh(sent, {id: Q, companyId: A, status: 'declined'}), 'superseded', 'quote follow-up stops after a decision');
 // Booking reminder: cancellation or a move between queueing and delivery supersedes it.
 const [created] = derive({companyId: A, recordKind: 'booking', after: booking('confirmed', 1)});
 assert.equal(checkTransitionFresh(created, booking('confirmed', 1)), 'current');
 assert.equal(checkTransitionFresh(created, booking('cancelled', 2)), 'superseded');
 assert.equal(checkTransitionFresh(created, booking('confirmed', 2, '2027-01-06T09:00:00Z')), 'superseded');
 assert.throws(() => checkTransitionFresh(derive({companyId: A, recordKind: 'booking', before: booking('confirmed', 1), after: booking('cancelled', 2)})[0], booking('confirmed', 1)), /Invalid/, 'an older re-read is a stale snapshot');
 // Overdue reminder: payment after queueing supersedes it; a payment notice stays current once recorded.
 const [overdue] = derive({companyId: A, recordKind: 'invoice', before: invoice('sent', 0), after: invoice('overdue', 0)});
 assert.equal(checkTransitionFresh(overdue, invoice('overdue', 0)), 'current');
 assert.equal(checkTransitionFresh(overdue, invoice('partial', 300)), 'superseded');
 assert.equal(checkTransitionFresh(overdue, invoice('paid', 1000)), 'superseded');
 const [payment] = derive({companyId: A, recordKind: 'invoice', before: invoice('sent', 0), after: invoice('partial', 400)});
 assert.equal(checkTransitionFresh(payment, invoice('paid', 1000)), 'current');
 assert.equal(checkTransitionFresh(payment, invoice('void', 0)), 'superseded');
 const [issued] = derive({companyId: A, recordKind: 'invoice', before: invoice('draft', 0), after: invoice('sent', 0)});
 assert.equal(checkTransitionFresh(issued, invoice('overdue', 0)), 'current');
 assert.throws(() => checkTransitionFresh({...done, kind: 'job.finished'}, job('completed')), /Invalid/);
});

test('catalogue lists every derivable kind', () => {
 assert.equal(COMMITTED_TRANSITION_KINDS.length, 25);
 assert.ok(Object.isFrozen(COMMITTED_TRANSITION_KINDS));
 for (const kind of ['job.completed', 'invoice.paid', 'invoice.payment_recorded', 'quote.approved', 'booking.rescheduled', 'visit.completed'])
  assert.ok(COMMITTED_TRANSITION_KINDS.includes(kind), kind);
});
