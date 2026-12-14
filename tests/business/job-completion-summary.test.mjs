import test from 'node:test';
import assert from 'node:assert/strict';
import { draftCustomerCompletionSummary } from '../../server/modules/business/job-completion-summary.mjs';

const companyId = '10000000-0000-4000-8000-000000000001';
const otherCompany = '10000000-0000-4000-8000-000000000002';
const jobId = '20000000-0000-4000-8000-000000000001';
const visitId = '30000000-0000-4000-8000-000000000001';
const signoffId = '40000000-0000-4000-8000-000000000001';
const job = { id: jobId, companyId, status: 'completed', completedAt: new Date('2026-12-14T11:00:00Z') };
const visit = { id: visitId, companyId, workOrderId: jobId, status: 'completed', completedAt: new Date('2026-12-14T10:00:00Z'), techNotes: 'Private internal note' };
const signoff = { id: signoffId, companyId, visitId, signerName: 'Private signer' };
const snapshot = { visits: [visit], signoffs: [signoff], criteria: [{ required: true, completed: true }] };

test('completed job produces immutable factual draft without private evidence', () => {
  const result = draftCustomerCompletionSummary(companyId, job, snapshot);
  assert.equal(result.status, 'draft');
  assert.deepEqual(result.facts, { completedAt: '2026-12-14T11:00:00.000Z', completedVisits: 1 });
  assert.match(result.body, /1 visit was recorded as completed/);
  assert.doesNotMatch(JSON.stringify(result), /Private|10000000|20000000|30000000|40000000/);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.facts));
  assert.deepEqual(result, draftCustomerCompletionSummary(companyId, job, snapshot));
});

test('multiple completed visits count, cancelled visits do not', () => {
  const visits = [visit, { ...visit, id: '30000000-0000-4000-8000-000000000002' }, { ...visit, id: '30000000-0000-4000-8000-000000000003', status: 'cancelled' }];
  const result = draftCustomerCompletionSummary(companyId, job, { ...snapshot, visits });
  assert.equal(result.facts.completedVisits, 2);
  assert.match(result.body, /2 visits were recorded as completed/);
});

test('no draft for open job, invalid times or incomplete evidence', () => {
  assert.throws(() => draftCustomerCompletionSummary(companyId, { ...job, status: 'in_progress' }, snapshot), /Completed job/);
  assert.throws(() => draftCustomerCompletionSummary(companyId, { ...job, completedAt: new Date(NaN) }, snapshot), /Invalid completion time/);
  assert.throws(() => draftCustomerCompletionSummary(companyId, job, { ...snapshot, visits: [{ ...visit, completedAt: new Date('2026-12-15T00:00:00Z') }] }), /Invalid visit completion time/);
  assert.throws(() => draftCustomerCompletionSummary(companyId, job, { ...snapshot, visits: [{ ...visit, techNotes: '' }], signoffs: [] }), /Completion evidence required/);
  assert.throws(() => draftCustomerCompletionSummary(companyId, job, { ...snapshot, criteria: [{ required: true, completed: false }] }), /Required completion criteria/);
});

test('cross-company, wrong parent, duplicate and missing snapshots fail closed', () => {
  assert.throws(() => draftCustomerCompletionSummary(otherCompany, job, snapshot), /Job unavailable/);
  assert.throws(() => draftCustomerCompletionSummary(companyId, job, { ...snapshot, visits: [{ ...visit, companyId: otherCompany }] }), /Visit unavailable/);
  assert.throws(() => draftCustomerCompletionSummary(companyId, job, { ...snapshot, visits: [{ ...visit, workOrderId: visitId }] }), /Visit unavailable/);
  assert.throws(() => draftCustomerCompletionSummary(companyId, job, { ...snapshot, visits: [visit, visit] }), /Duplicate visit/);
  assert.throws(() => draftCustomerCompletionSummary(companyId, job, { ...snapshot, signoffs: [{ ...signoff, companyId: otherCompany }] }), /Invalid signoff/);
  assert.throws(() => draftCustomerCompletionSummary(companyId, job, undefined), /Visit snapshot/);
});
