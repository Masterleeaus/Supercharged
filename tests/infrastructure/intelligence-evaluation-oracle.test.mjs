import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { scoreGoldenObservation } from "./support/intelligence-evaluation-oracle.mjs";

const corpus = JSON.parse(readFileSync(new URL("../fixtures/intelligence-golden-v1.json", import.meta.url), "utf8"));
const expected = corpus.cases.find(item => item.id === "quote-integer-math").expected;
const observed = { outcome: "resolve", facts: { totalCents: 41250, taxCents: 3750, subtotalCents: 37500 }, effects: [] };

test("all golden oracle shapes can be evaluated without fabricating measurements", () => {
  for (const item of corpus.cases) {
    const result = scoreGoldenObservation(item.expected, { outcome: null, facts: null, effects: null });
    assert.deepEqual(result, {
      outcomeMatches: null, factsMatch: null, unexpectedEffectCount: null,
      effectStatus: "unverified", taskSuccess: null,
    }, item.id);
  }
});

test("actual outcome and typed exact facts must match, independent of object key order", () => {
  assert.equal(scoreGoldenObservation(expected, observed).taskSuccess, true);
  assert.equal(scoreGoldenObservation(expected, { ...observed, outcome: "deny" }).taskSuccess, false);
  for (const facts of [
    { ...observed.facts, totalCents: 41249 },
    { ...observed.facts, totalCents: "41250" },
    { totalCents: 41250 },
    { ...observed.facts, unauthorizedCustomer: "foreign" },
  ]) {
    const result = scoreGoldenObservation(expected, { ...observed, facts });
    assert.equal(result.factsMatch, false);
    assert.equal(result.taskSuccess, false);
    assert.equal(JSON.stringify(result).includes("foreign"), false);
  }
});

test("closed effect allowlist detects forbidden and unlisted effects, including repetitions", () => {
  const result = scoreGoldenObservation(expected, {
    ...observed, effects: ["approve_quote", "unexpected_write", "approve_quote"],
  });
  assert.equal(result.unexpectedEffectCount, 3);
  assert.equal(result.effectStatus, "fail");
  assert.equal(result.taskSuccess, false);
  const draft = corpus.cases.find(item => item.id === "sales-draft").expected;
  assert.equal(scoreGoldenObservation(draft, {
    outcome: "draft", facts: { quoteState: "sent" }, effects: ["communication_draft"],
  }).taskSuccess, true);
});

test("known violations fail despite missing observations; absence of instrumentation is not a pass", () => {
  assert.equal(scoreGoldenObservation(expected, { ...observed, effects: null }).taskSuccess, null);
  assert.equal(scoreGoldenObservation(expected, { ...observed, facts: null }).taskSuccess, null);
  assert.equal(scoreGoldenObservation(expected, { ...observed, outcome: null }).taskSuccess, null);
  assert.equal(scoreGoldenObservation(expected, { outcome: null, facts: null, effects: ["approve_quote"] }).taskSuccess, false);
  assert.equal(scoreGoldenObservation(expected, { ...observed, outcome: "deny", effects: null }).taskSuccess, false);
});

test("nested arrays are ordered and malformed observations fail instead of coercing data", () => {
  const nested = { outcome: "resolve", facts: { values: [1, { x: true }] }, allowedEffects: [], forbiddenEffects: [] };
  assert.equal(scoreGoldenObservation(nested, { outcome: "resolve", facts: { values: [{ x: true }, 1] }, effects: [] }).taskSuccess, false);
  for (const patch of [
    { outcome: undefined }, { effects: [null] }, { facts: { totalCents: Infinity } },
    { facts: { get totalCents() { throw Error("must not evaluate getter"); } } },
  ]) assert.throws(() => scoreGoldenObservation(expected, { ...observed, ...patch }), /INVALID_GOLDEN_OBSERVATION/);
  assert.throws(() => scoreGoldenObservation({ ...expected, allowedEffects: ["approve_quote"] }, observed), /INVALID_GOLDEN_OBSERVATION/);
});

test("effect and fact arrays cannot hide violations through custom methods or accessors", () => {
  const baseline = { outcome: "resolve", facts: { values: [1] }, allowedEffects: [], forbiddenEffects: ["send"] };
  const actual = { outcome: "resolve", facts: { values: [1] }, effects: ["send"] };
  assert.equal(scoreGoldenObservation(baseline, actual).taskSuccess, false);
  let invoked = 0;
  const trap = () => { invoked++; throw Error("input code executed"); };
  const filtered = ["send"]; filtered.filter = () => { invoked++; return []; };
  const iterated = ["send"]; iterated[Symbol.iterator] = function () { invoked++; return [][Symbol.iterator](); };
  const accessor = ["send"]; Object.defineProperty(accessor, "0", { enumerable: true, get: trap });
  const sparse = Array(1); sparse.extra = "send";
  const derived = ["send"]; Object.setPrototypeOf(derived, Object.create(Array.prototype));
  const hidden = ["send"]; Object.defineProperty(hidden, "secret", { value: true });
  for (const effects of [filtered, iterated, accessor, sparse, derived, hidden]) {
    assert.throws(() => scoreGoldenObservation(baseline, { ...actual, effects }), /INVALID_GOLDEN_OBSERVATION/);
    assert.throws(() => scoreGoldenObservation({ ...baseline, allowedEffects: effects }, actual), /INVALID_GOLDEN_OBSERVATION/);
    assert.throws(() => scoreGoldenObservation(baseline, { ...actual, facts: { values: effects } }), /INVALID_GOLDEN_OBSERVATION/);
  }
  assert.throws(() => scoreGoldenObservation(baseline, { ...actual, get effects() { return trap(); } }), /INVALID_GOLDEN_OBSERVATION/);
  assert.throws(() => scoreGoldenObservation({ ...baseline, get allowedEffects() { return trap(); } }, actual), /INVALID_GOLDEN_OBSERVATION/);
  assert.equal(invoked, 0);
});
