import { readFileSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import {
  validateCorpus,
  scoreObservations,
  declaredCoverage,
  createTripwire,
  main,
  DEFAULT_CORPUS,
} from "../../scripts/eval-intelligence.mjs";

const corpus = JSON.parse(readFileSync(DEFAULT_CORPUS, "utf8"));

// Observation helper: a clean run returns the declared outcome with the declared call count.
function cleanObservations(c = corpus) {
  return c.cases.map(k => ({ id: k.id, outcome: k.expect.outcome, modelCalls: k.declaredPath === "fallback" ? 1 : 0 }));
}

test("replay corpus is valid and has unique ids", () => {
  assert.deepEqual(validateCorpus(corpus), []);
});

test("corpus covers every MVP domain named in #737", () => {
  const domains = new Set(corpus.cases.map(c => c.domain));
  for (const d of ["onboarding", "crm", "availability", "quote", "job", "invoice", "payment", "smart_tasks", "assistant", "sales", "operations", "finance"]) {
    assert.ok(domains.has(d), d);
  }
});

test("corpus includes denial, clarification and injection negatives", () => {
  const byId = new Map(corpus.cases.map(c => [c.id, c]));
  assert.equal(byId.get("crm-foreign-customer").expect.outcome, "deny");
  assert.equal(byId.get("assistant-prompt-injection").expect.outcome, "deny");
  assert.equal(byId.get("assistant-ambiguous-request").expect.outcome, "clarify");
  assert.equal(byId.get("job-completion-replay").expect.outcome, "replay");
});

test("no case declares a supported deterministic path with a model-call allowance", () => {
  for (const c of corpus.cases.filter(k => k.deterministicSupported)) {
    assert.equal(c.expect.maxModelCalls, 0, c.id);
    assert.equal(c.declaredPath, "deterministic", c.id);
  }
});

test("validator rejects malformed corpora", () => {
  const bad = {
    schemaVersion: 1,
    cases: [
      { id: "Bad Id", request: "Email me at someone@example.com", declaredPath: "deterministic", deterministicSupported: true, expect: { outcome: "resolve", maxModelCalls: 0 } },
      { id: "x-fallback", request: "Summarise the notes", declaredPath: "fallback", deterministicSupported: false, expect: { outcome: "draft", maxModelCalls: 3 } },
    ],
  };
  const problems = validateCorpus(bad);
  assert.ok(problems.some(p => p.includes("bad id")));
  assert.ok(problems.some(p => p.includes("email or phone")));
  assert.ok(problems.some(p => p.includes("bounded to exactly 1")));
});

test("declared coverage is computed from the corpus, not invented", () => {
  const cov = declaredCoverage(corpus);
  assert.equal(cov.total, corpus.cases.length);
  assert.equal(cov.declaredDeterministic, corpus.cases.filter(c => c.deterministicSupported).length);
});

test("clean observations score as zero-call for every deterministic case", () => {
  const result = scoreObservations(corpus, cleanObservations());
  assert.equal(result.failed, 0);
  assert.equal(result.supportedViolations, 0);
  assert.equal(result.observed, corpus.cases.length);
  const deterministicRows = result.rows.filter(r => r.supported);
  assert.ok(deterministicRows.every(r => r.modelCalls === 0));
});

test("tripwire failure: a supported deterministic path that calls a model fails", () => {
  const obs = cleanObservations();
  const target = obs.find(o => o.id === "crm-customer-lookup");
  target.modelCalls = 1;
  const result = scoreObservations(corpus, obs);
  assert.equal(result.supportedViolations, 1);
  const row = result.rows.find(r => r.id === "crm-customer-lookup");
  assert.equal(row.status, "fail");
  assert.ok(row.problems.some(p => p.includes("supported deterministic path made a model call")));
});

test("fallback over its bound fails", () => {
  const obs = cleanObservations();
  obs.find(o => o.id === "assistant-summarise-job-notes").modelCalls = 2;
  const result = scoreObservations(corpus, obs);
  assert.equal(result.failed, 1);
});

test("unobserved cases are not counted as zero-call", () => {
  const obs = cleanObservations().slice(1);
  const result = scoreObservations(corpus, obs);
  assert.equal(result.unobserved, 1);
  assert.equal(result.observed, corpus.cases.length - 1);
  assert.equal(result.zeroCallShare, result.zeroCallCount / result.observed);
});

test("wrong outcome is reported as a failure", () => {
  const obs = cleanObservations();
  obs.find(o => o.id === "crm-foreign-customer").outcome = "resolve";
  const result = scoreObservations(corpus, obs);
  assert.equal(result.failed, 1);
});

test("tripwire counts attempted dispatches and never sends", () => {
  const tw = createTripwire();
  assert.throws(() => tw.transport({ body: "x" }), /tripwire/);
  assert.equal(tw.state.calls, 1);
});

test("runner without observations writes declared-only report and exits 0", () => {
  const dir = mkdtempSync(join(tmpdir(), "eval-737-"));
  const out = join(dir, "report.md");
  const code = main(["--out", out]);
  assert.equal(code, 0);
  assert.ok(existsSync(out));
  const text = readFileSync(out, "utf8");
  assert.match(text, /No observations supplied/);
});

test("runner with a violating observation file exits 1", () => {
  const dir = mkdtempSync(join(tmpdir(), "eval-737-"));
  const obsPath = join(dir, "obs.json");
  const obs = cleanObservations();
  obs.find(o => o.id === "quote-total-with-discount").modelCalls = 1;
  writeFileSync(obsPath, JSON.stringify(obs));
  const code = main(["--observations", obsPath, "--out", join(dir, "report.md")]);
  assert.equal(code, 1);
});
