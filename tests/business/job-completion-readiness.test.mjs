import test from "node:test";
import assert from "node:assert/strict";
import { jobCompletionReadiness } from "../../server/modules/business/job-completion-readiness.mjs";

const companyId = "10000000-0000-4000-8000-000000000001";
const other = "10000000-0000-4000-8000-000000000002";
const job = { id: "10000000-0000-4000-8000-000000000003", companyId, status: "in_progress" };
const visit = { id: "10000000-0000-4000-8000-000000000004", companyId, workOrderId: job.id, status: "completed", techNotes: "private technician note" };
const now = new Date("2026-12-15T00:00:00Z");
const snapshot = { visits: [visit], signoffs: [], criteria: [{ required: true, completed: true }] };
const readiness = (s = snapshot, j = job) => jobCompletionReadiness(companyId, j, s, now);

test("ready projection is deterministic, read-only and contains no private completion evidence", () => {
  const before = JSON.stringify({ job, snapshot });
  const result = readiness();
  assert.deepEqual(result, { state: "ready", blocker: null });
  assert.deepEqual(readiness(), result);
  assert.ok(Object.isFrozen(result));
  assert.equal(JSON.stringify({ job, snapshot }), before);
  assert.equal(JSON.stringify(result).includes(visit.techNotes), false);
});

test("canonical visit and evidence blockers stay distinct", () => {
  assert.deepEqual(readiness({ ...snapshot, visits: [] }), { state: "blocked", blocker: "visits_outstanding" });
  assert.deepEqual(readiness({ ...snapshot, visits: [{ ...visit, status: "scheduled" }] }), { state: "blocked", blocker: "visits_outstanding" });
  assert.deepEqual(readiness({ ...snapshot, visits: [{ ...visit, techNotes: null }] }), { state: "blocked", blocker: "completion_evidence_missing" });
  assert.deepEqual(readiness({ ...snapshot, criteria: [{ required: true, completed: false }] }), { state: "blocked", blocker: "required_criteria_outstanding" });
});

test("canonical signoff can satisfy evidence, but invalid snapshots and wrong companies fail closed", () => {
  const signoff = { id: "10000000-0000-4000-8000-000000000005", companyId, visitId: visit.id, signerName: "Private signer" };
  const signed = { ...snapshot, visits: [{ ...visit, techNotes: null }], signoffs: [signoff] };
  assert.equal(readiness(signed).state, "ready");
  assert.throws(() => readiness({ ...signed, signoffs: [{ ...signoff, companyId: other }] }), /readiness unavailable/);
  assert.throws(() => readiness({ ...snapshot, visits: [{ ...visit, companyId: other }] }), /readiness unavailable/);
  assert.throws(() => readiness(snapshot, { ...job, companyId: other }), /readiness unavailable/);
  assert.throws(() => readiness({ ...snapshot, visits: [visit, visit] }), /readiness unavailable/);
});

test("readiness cannot advance a draft, scheduled or cancelled job; completed is not a new action", () => {
  for (const status of ["draft", "scheduled", "cancelled"]) {
    assert.deepEqual(readiness(snapshot, { ...job, status }), { state: "blocked", blocker: "job_not_in_progress" });
  }
  assert.deepEqual(readiness(snapshot, { ...job, status: "completed" }), { state: "already_completed", blocker: null });
  assert.throws(() => readiness(snapshot, { ...job, status: "unknown" }), /readiness unavailable/);
});
