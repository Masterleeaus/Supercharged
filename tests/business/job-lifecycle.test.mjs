import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planVisitAssignment, planVisitTransition, assertJobCompletion, planJobTransition } from '../../server/modules/business/job-lifecycle.mjs';
const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const A = uuid(1), B = uuid(2), J = uuid(3), V = uuid(4), U = uuid(5);
const now = new Date('2026-12-14T07:16:29Z');
const job = (status = 'scheduled') => ({ id: J, companyId: A, status });
const visit = (status = 'scheduled', more = {}) => ({ id: V, companyId: A, workOrderId: J, status, assignedUserId: U, ...more });
const snapshot = (visits = [], more = {}) => ({ visits, signoffs: [], criteria: [], ...more });
const done = () => visit('completed', { techNotes: 'Service completed' });
test('assignment requires a current member and a scheduled visit', () => {
  const m = { companyId: A, userId: U, active: true };
  assert.deepEqual(planVisitAssignment(A, job(), visit('scheduled', { assignedUserId: null }), m), { assignedUserId: U });
  assert.equal(planVisitAssignment(A, job(), visit(), m), null);
  for (const bad of [{ ...m, companyId: B }, { ...m, active: false }, { ...m, active: 'true' }, null]) assert.throws(() => planVisitAssignment(A, job(), visit(), bad), /membership/);
  assert.throws(() => planVisitAssignment(A, job('completed'), visit(), m), /assigned/);
  assert.throws(() => planVisitAssignment(A, job(), visit('in_progress'), m), /assigned/);
});
test('visit transitions respect assignment and timestamps', () => {
  assert.deepEqual(planVisitTransition(A, job(), visit(), 'arrived', now), { status: 'arrived', arrivedAt: now });
  assert.deepEqual(planVisitTransition(A, job('in_progress'), visit('arrived'), 'in_progress', now), { status: 'in_progress' });
  assert.deepEqual(planVisitTransition(A, job('in_progress'), visit('in_progress'), 'completed', now), { status: 'completed', completedAt: now });
  assert.throws(() => planVisitTransition(A, job(), visit('scheduled', { assignedUserId: null }), 'arrived', now), /assignment/);
  assert.deepEqual(planVisitTransition(A, job(), visit('scheduled', { assignedUserId: null }), 'cancelled', now), { status: 'cancelled' });
});
test('invalid and terminal visit transitions fail; same status is a no-op', () => {
  assert.throws(() => planVisitTransition(A, job(), visit(), 'completed', now), /transition/);
  assert.throws(() => planVisitTransition(A, job(), visit('completed'), 'scheduled', now), /transition/);
  assert.throws(() => planVisitTransition(A, job('cancelled'), visit(), 'arrived', now), /transition/);
  assert.equal(planVisitTransition(A, job(), visit(), 'scheduled', now), null);
});
test('job scheduling and start require actual visit state', () => {
  assert.deepEqual(planJobTransition(A, job('draft'), 'scheduled', now, snapshot([visit()])), { status: 'scheduled' });
  assert.throws(() => planJobTransition(A, job('draft'), 'scheduled', now, snapshot()), /visit required/i);
  assert.deepEqual(planJobTransition(A, job(), 'in_progress', now, snapshot([visit('arrived')])), { status: 'in_progress' });
  assert.throws(() => planJobTransition(A, job(), 'in_progress', now, snapshot([visit()])), /assigned visit/);
});
test('completion requires all visits terminal and at least one completed', () => {
  for (const rows of [[], [visit('cancelled')], [done(), visit('scheduled', { id: uuid(6) })]]) {
    assert.throws(() => assertJobCompletion(A, job('in_progress'), rows, [], []), /all visits/);
  }
  assert.deepEqual(planJobTransition(A, job('in_progress'), 'completed', now, snapshot([done(), visit('cancelled', { id: uuid(6) })])), { status: 'completed', completedAt: now });
});
test('completion evidence and required criteria cannot be skipped', () => {
  const rows = [visit('completed')];
  assert.throws(() => assertJobCompletion(A, job('in_progress'), rows, [], []), /evidence/);
  const signoff = { id: uuid(7), companyId: A, visitId: V, signerName: 'Customer' };
  assert.doesNotThrow(() => assertJobCompletion(A, job('in_progress'), rows, [signoff], [{ required: false, completed: false }]));
  assert.throws(() => assertJobCompletion(A, job('in_progress'), rows, [signoff], [{ required: true, completed: false }]), /outstanding/);
  assert.throws(() => assertJobCompletion(A, job('in_progress'), rows, [signoff], [{ required: true, completed: 'true' }]), /criterion/);
  assert.throws(() => assertJobCompletion(A, job('in_progress'), rows, [{ ...signoff, companyId: B }], []), /signoff/);
  assert.throws(() => assertJobCompletion(A, job('in_progress'), rows, [{ ...signoff, visitId: uuid(8) }], []), /signoff/);
});
test('cancellation requires no outstanding visits; terminal jobs cannot reopen', () => {
  assert.throws(() => planJobTransition(A, job(), 'cancelled', now, snapshot([visit()])), /outstanding/);
  assert.deepEqual(planJobTransition(A, job(), 'cancelled', now, snapshot([visit('cancelled')])), { status: 'cancelled' });
  for (const status of ['completed', 'cancelled']) assert.throws(() => planJobTransition(A, job(status), 'scheduled', now, snapshot([visit()])), /transition/);
  assert.equal(planJobTransition(A, job('completed'), 'completed', now), null);
});
test('cross-company, wrong-parent, duplicate and missing snapshots fail closed', () => {
  assert.throws(() => planJobTransition(B, job(), 'in_progress', now, snapshot()), /unavailable/);
  assert.throws(() => planVisitTransition(A, job(), visit('scheduled', { workOrderId: uuid(9) }), 'arrived', now), /unavailable/);
  assert.throws(() => planJobTransition(A, job(), 'in_progress', now, snapshot([visit('arrived', { companyId: B })])), /unavailable/);
  assert.throws(() => planJobTransition(A, job(), 'in_progress', now, snapshot([visit(), visit()])), /Duplicate/);
  assert.throws(() => planJobTransition(A, job(), 'in_progress', now), /snapshot/);
  assert.throws(() => assertJobCompletion(A, job('in_progress'), [done()], [], undefined), /snapshot/);
  assert.throws(() => planVisitTransition(A, job(), visit(), 'arrived', new Date(NaN)), /timestamp/);
});

test('draft visit activity and completion before parent start are refused', () => {
  for (const [from,to] of [['scheduled','arrived'],['arrived','in_progress'],['in_progress','completed']]) {
    assert.throws(() => planVisitTransition(A, job('draft'), visit(from), to, now), /Schedule job/);
  }
  assert.throws(() => planVisitTransition(A, job('scheduled'), visit('in_progress'), 'completed', now), /Start job/);
  assert.deepEqual(planVisitTransition(A, job('draft'), visit(), 'cancelled', now), {status:'cancelled'});
});
test('historical stranded visits permit explicit parent recovery, not evidence bypass', () => {
  for (const status of ['arrived','in_progress','completed']) {
    const rows=[visit(status)];
    assert.deepEqual(planJobTransition(A, job('draft'), 'scheduled', now, snapshot(rows)), {status:'scheduled'});
    assert.deepEqual(planJobTransition(A, job('scheduled'), 'in_progress', now, snapshot(rows)), {status:'in_progress'});
    assert.throws(() => planJobTransition(A, job('draft'), 'scheduled', now, snapshot([visit(status,{assignedUserId:null})])), /visit required/i);
  }
  assert.throws(() => planJobTransition(A, job('draft'), 'scheduled', now, snapshot([visit('cancelled')])), /visit required/i);
  assert.throws(() => planJobTransition(A, job('draft'), 'completed', now, snapshot([done()])), /transition/);
  assert.throws(() => planJobTransition(A, job('in_progress'), 'completed', now, snapshot([visit('completed')])), /evidence/);
  assert.deepEqual(planJobTransition(A, job('in_progress'), 'completed', now, snapshot([done()])), {status:'completed',completedAt:now});
});
