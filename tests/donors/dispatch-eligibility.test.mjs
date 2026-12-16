import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { recommendDispatch } from './support/dispatch-eligibility.mjs';

const context = {companyId: 'a', jobId: 'j', revision: 4};
const worker = (workerId = 'w', changes = {}) => ({companyId: 'a', workerId, jobId: 'j', jobRevision: 4, available: true, conflict: false, capacity: 10, allocated: 2, skills: ['clean'], human: true, allowedSites: ['site'], ...changes});
const job = (workers = [worker()], changes = {}) => ({...context, requiredSkills: ['clean'], humanRequired: true, siteId: 'site', demand: 3, dispatchable: true, workers, ...changes});
const run = (workers, changes) => recommendDispatch(context, job(workers, changes));

test('rank by remaining capacity then stable ID; input order and geography do not affect rank', () => {
  const a = worker('a', {location: {lat: -37.8, lon: 145}}), b = worker('b'), c = worker('c', {capacity: 12});
  const out = run([b, c, a]);
  assert.deepEqual(out, run([a, b, c]));
  assert.deepEqual(out.eligible.map(x => x.workerId), ['c', 'a', 'b']);
  assert.equal(out.requiresCanonicalRecheck, true);
});
for (const [label, changes, reason] of [
  ['unavailable', {available: false}, 'unavailable_or_conflict'],
  ['conflicting', {conflict: true}, 'unavailable_or_conflict'],
  ['unknown availability', {available: null}, 'invalid_worker_evidence'],
  ['unknown capacity', {capacity: null}, 'invalid_worker_evidence'],
  ['string capacity', {capacity: '10'}, 'invalid_worker_evidence'],
  ['NaN capacity', {capacity: NaN}, 'invalid_worker_evidence'],
  ['infinite capacity', {capacity: Infinity}, 'invalid_worker_evidence'],
  ['fractional allocation', {allocated: 1.5}, 'invalid_worker_evidence'],
  ['negative allocation', {allocated: -1}, 'invalid_worker_evidence'],
  ['overload', {allocated: 11}, 'insufficient_capacity'],
  ['missing competency', {skills: []}, 'missing_competency'],
  ['unknown competency', {skills: null}, 'invalid_worker_evidence'],
  ['missing human', {human: false}, 'human_required'],
  ['site restriction', {allowedSites: []}, 'site_not_permitted'],
  ['invalid coordinates', {location: {lat: 91, lon: 0}}, 'invalid_worker_evidence'],
]) test(label, () => {
  const out = run([worker('w', changes)]);
  assert.equal(out.kind, 'abstain');
  assert.equal(out.excluded[0].reason, reason);
});
test('foreign, unscoped, stale and duplicated rows fail closed without returning worker identifiers', () => {
  for (const [changes, reason] of [[{companyId: 'b'}, 'scope_mismatch'], [{companyId: undefined}, 'invalid_worker_evidence'], [{jobRevision: 3}, 'stale_worker_evidence'], [{jobId: undefined}, 'invalid_worker_evidence'], [{jobId: 'other'}, 'scope_mismatch']]) {
    const out = run([worker('safe'), worker('secret', changes)]);
    assert.deepEqual(out, {kind: 'abstain', reason, eligible: [], excluded: [], requiresCanonicalRecheck: true});
  }
  assert.equal(run([worker(), worker()]).reason, 'duplicate_worker');
});
test('job and context are scoped and queue is dispatchable', () => {
  assert.equal(run([], {companyId: 'b'}).reason, 'scope_mismatch');
  assert.equal(run([], {jobId: 'other'}).reason, 'scope_mismatch');
  assert.equal(run([], {revision: 3}).reason, 'stale_revision');
  assert.equal(run([], {dispatchable: false}).reason, 'not_dispatchable');
  assert.equal(run([], {demand: 0}).reason, 'invalid_job_evidence');
  assert.equal(run([], {demand: '3'}).reason, 'invalid_job_evidence');
  assert.equal(recommendDispatch({}, job()).reason, 'invalid_context');
});
test('race recheck: new revision invalidates prior recommendation, changed capacity removes candidate', () => {
  assert.equal(run().kind, 'recommendation');
  assert.equal(recommendDispatch({...context, revision: 5}, job()).reason, 'stale_revision');
  assert.equal(run([worker('w', {allocated: 8})]).kind, 'abstain');
});
test('bounded list and malformed projection; getters never invoked for ordinary records', () => {
  assert.equal(run(Array.from({length: 201}, (_, i) => worker(`w${i}`))).reason, 'invalid_worker_list');
  let called = false;
  const w = worker(); Object.defineProperty(w, 'available', {get() {called = true; return true;}});
  assert.equal(run([w]).reason, 'invalid_worker_evidence'); assert.equal(called, false);
  assert.equal(run([Object.create(worker())]).reason, 'invalid_worker_evidence');
});
test('reject sparse, accessor and custom-iterator arrays without invoking supplied methods', () => {
  let called = false;
  const rows = [worker()]; Object.defineProperty(rows, '0', {get() {called = true; return worker();}});
  assert.equal(run(rows).reason, 'invalid_worker_list');
  const skills = ['clean']; skills[Symbol.iterator] = function* () {called = true; yield 'clean';};
  assert.equal(run([worker('w', {skills})]).kind, 'abstain');
  assert.equal(run(new Array(1)).reason, 'invalid_worker_list');
  assert.equal(called, false);
});
test('pure provider-off reference: bounded 10k evaluations; no mutation or assignment', () => {
  const input = job(Array.from({length: 20}, (_, i) => worker(`w${i}`)));
  const before = JSON.stringify(input);
  const start = performance.now();
  for (let i = 0; i < 10000; i++) assert.equal(recommendDispatch(context, input).eligible.length, 20);
  const elapsed = performance.now() - start;
  assert.equal(JSON.stringify(input), before);
  console.log(`dispatch preparation benchmark: 10000 evaluations x 20 workers in ${elapsed.toFixed(1)}ms; zero model/provider calls by construction`);
});
test('same-company same-revision worker evidence cannot cross job boundaries', () => {
  const other = {...context, jobId: 'other'};
  const borrowed = job([worker()], {jobId: other.jobId});
  assert.deepEqual(recommendDispatch(other, borrowed), {kind: 'abstain', reason: 'scope_mismatch', eligible: [], excluded: [], requiresCanonicalRecheck: true});
  assert.equal(recommendDispatch(other, job([worker('w', {jobId: other.jobId})], {jobId: other.jobId})).kind, 'recommendation');
  const missing = worker(); delete missing.jobId;
  assert.equal(run([missing]).reason, 'invalid_worker_evidence');
});
