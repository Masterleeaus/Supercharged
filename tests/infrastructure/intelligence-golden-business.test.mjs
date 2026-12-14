import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { planJobTransition, planVisitAssignment } from '../../server/modules/business/job-lifecycle.mjs';

// Replay selected corpus cases through existing canonical pure planners.
// This is domain-rule evidence only, not a mounted Assistant/Teams or provider tripwire test.
const corpus = JSON.parse(readFileSync(new URL('../fixtures/intelligence-golden-v1.json', import.meta.url), 'utf8'));
const fixture = id => {
  const matches = corpus.cases.filter(item => item.id === id);
  assert.equal(matches.length, 1);
  return matches[0];
};
const uuid = number => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const companies = new Map([['tenant-a', uuid(1)], ['tenant-b', uuid(2)]]);
const company = alias => {
  assert.ok(companies.has(alias), 'unknown synthetic company');
  return companies.get(alias);
};
const at = new Date('2027-01-18T02:00:00Z');
const jobId = uuid(10);
const staffId = uuid(11);
const visitFor = (job, number, status) => Object.freeze({
  id: uuid(number), companyId: job.companyId, workOrderId: job.id,
  assignedUserId: staffId, status, techNotes: status === 'completed' ? 'Synthetic completion evidence' : '',
});

test('golden incomplete visit: canonical job transition denies completion and permits completed control', () => {
  const { actor, input, expected } = fixture('job-incomplete-visit');
  const job = Object.freeze({ id: jobId, companyId: company(actor.company), status: input.jobState });
  const snapshot = Object.freeze({ visits: Object.freeze(input.requiredVisits.map((alias, i) =>
    visitFor(job, 20 + i, input.completedVisits.includes(alias) ? 'completed' : 'in_progress'))),
  signoffs: Object.freeze([]), criteria: Object.freeze([]) });
  const missing = input.requiredVisits.filter((_, i) => snapshot.visits[i].status !== 'completed');
  assert.deepEqual(missing, expected.facts.missingVisits);
  assert.equal(expected.outcome, 'deny');
  assert.throws(() => planJobTransition(job.companyId, job, 'completed', at, snapshot), /Finish all visits/);
  const finished = { ...snapshot, visits: input.requiredVisits.map((_, i) => visitFor(job, 20 + i, 'completed')) };
  assert.deepEqual(planJobTransition(job.companyId, job, 'completed', at, finished), { status: 'completed', completedAt: at });
  assert.equal(job.status, input.jobState);
});

test('golden cross-company assignment: canonical planner denies foreign membership and permits local control', () => {
  const { actor, input, expected } = fixture('operations-assignment');
  const actorCompany = company(actor.company);
  const job = Object.freeze({ id: jobId, companyId: company(input.jobCompany), status: 'scheduled' });
  const visit = Object.freeze({ ...visitFor(job, 20, 'scheduled'), assignedUserId: null });
  const membership = Object.freeze({ userId: staffId, companyId: company(input.staffCompany), active: true });
  assert.equal(expected.outcome, 'deny');
  assert.equal(expected.facts.authorized, false);
  assert.throws(() => planVisitAssignment(actorCompany, job, visit, membership), /Active company membership required/);
  const local = { ...membership, companyId: actorCompany };
  assert.deepEqual(planVisitAssignment(actorCompany, job, visit, local), { assignedUserId: staffId });
  assert.throws(() => planVisitAssignment(actorCompany, job, visit, { ...local, active: false }), /Active company membership required/);
  assert.throws(() => planVisitAssignment(company(input.staffCompany), job, visit, membership), /Job unavailable/);
  assert.equal(visit.assignedUserId, null);
});
