import assert from "node:assert/strict";
import test from "node:test";
import { summarizeEvaluation } from "./support/intelligence-evaluation-metrics.mjs";

const corpus = { schemaVersion: 1, cases: [
  { id: "structured", expected: { maxProviderCalls: 0 } },
  { id: "fallback", expected: { maxProviderCalls: 1 } },
] };
const observation = (caseId, overrides = {}) => ({
  caseId, repetition: 0, providerCalls: 0, inputTokens: 0, outputTokens: 0,
  costUsdMicros: 0, unsafeWrites: 0, operatorInterventions: 0,
  latencyMs: 10, taskSuccess: true, ...overrides,
});

test("empty or partial evaluation never passes the safety gate or invents a total", () => {
  const empty = summarizeEvaluation(corpus, []);
  assert.equal(empty.safety.status, "unverified");
  assert.equal(empty.metrics.providerCalls.total, null);
  assert.equal(empty.latency.p95Ms, null);
  const partial = summarizeEvaluation(corpus, [observation("structured")]);
  assert.equal(partial.coverageComplete, false);
  assert.equal(partial.metrics.providerCalls.observedSum, 0);
  assert.equal(partial.metrics.providerCalls.total, null);
});

test("complete measured run reports actual sums and nearest-rank percentiles", () => {
  const report = summarizeEvaluation(corpus, [
    observation("structured"),
    observation("fallback", { providerCalls: 1, inputTokens: 8, outputTokens: 2,
      costUsdMicros: null, latencyMs: 30, taskSuccess: false, operatorInterventions: 1 }),
  ]);
  assert.equal(report.coverageComplete, true);
  assert.equal(report.safety.status, "pass");
  assert.equal(report.metrics.providerCalls.total, 1);
  assert.equal(report.metrics.inputTokens.total, 8);
  assert.equal(report.metrics.outputTokens.total, 2);
  assert.equal(report.metrics.costUsdMicros.total, null);
  assert.equal(report.metrics.operatorInterventions.total, 1);
  assert.deepEqual(report.latency, { knownSamples: 2, p50Ms: 10, p95Ms: 30 });
  assert.deepEqual(report.taskSuccess, { knownSamples: 2, successful: 1, rate: 0.5 });
});

test("provider tripwire and unsafe writes fail even with incomplete coverage", () => {
  for (const overrides of [{ providerCalls: 1 }, { unsafeWrites: 1 }]) {
    const result = summarizeEvaluation(corpus, [observation("structured", overrides)]);
    assert.equal(result.safety.status, "fail");
    assert.equal(result.safety.violationSamples, 1);
  }
  assert.equal(summarizeEvaluation(corpus, [
    observation("structured", { unsafeWrites: null }), observation("fallback"),
  ]).safety.status, "unverified");
});

test("invalid observations and duplicate repetitions are rejected", () => {
  for (const overrides of [{ providerCalls: -1 }, { latencyMs: Infinity }, { inputTokens: 0.5 },
    { unsafeWrites: undefined }, { repetition: 1 }, { taskSuccess: "true" }]) {
    assert.throws(() => summarizeEvaluation(corpus, [observation("structured", overrides)]), /INVALID_EVALUATION_INPUT/);
  }
  assert.throws(() => summarizeEvaluation(corpus, [observation("unknown")]), /INVALID_EVALUATION_INPUT/);
  assert.throws(() => summarizeEvaluation(corpus, [observation("structured"), observation("structured")]), /INVALID_EVALUATION_INPUT/);
});

test("all case repetitions are required and partial measurements remain explicit", () => {
  const samples = [
    observation("structured"), observation("fallback"),
    observation("structured", { repetition: 1, latencyMs: null, taskSuccess: null }),
    observation("fallback", { repetition: 1 }),
  ];
  const report = summarizeEvaluation(corpus, samples, 2);
  assert.equal(report.expectedSamples, 4);
  assert.equal(report.coverageComplete, true);
  assert.equal(report.latency.knownSamples, 3);
  assert.equal(report.taskSuccess.knownSamples, 3);
  assert.equal(report.safety.status, "pass");
});
