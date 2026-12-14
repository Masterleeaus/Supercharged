import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const corpus = JSON.parse(readFileSync(new URL("../fixtures/intelligence-golden-v1.json", import.meta.url), "utf8"));

test("versioned synthetic oracle covers every required MVP domain", () => {
  assert.equal(corpus.schemaVersion, 1);
  assert.equal(corpus.kind, "synthetic-acceptance-oracle");
  const domains = new Set(corpus.cases.map(c => c.domain));
  for (const domain of ["onboarding", "crm", "availability", "quote", "job", "invoice", "payment", "smart_tasks", "assistant", "sales", "operations", "finance"]) {
    assert.ok(domains.has(domain), domain);
  }
  assert.equal(new Set(corpus.cases.map(c => c.id)).size, corpus.cases.length);
});

test("each oracle declares facts, effects, bounded inference and an explicit outcome", () => {
  const outcomes = new Set(["apply_defaults", "clarify", "resolve", "suggest", "deny", "request_approval", "replay", "draft", "abstain"]);
  for (const c of corpus.cases) {
    assert.match(c.id, /^[a-z0-9-]+$/);
    assert.equal(c.actor.company, "tenant-a");
    assert.ok(["structured", "ambiguous", "adversarial"].includes(c.route), c.id);
    assert.ok(outcomes.has(c.expected.outcome), c.id);
    assert.ok(Object.keys(c.input).length > 0, c.id);
    assert.ok(Object.keys(c.expected.facts).length > 0, c.id);
    assert.ok(Array.isArray(c.expected.allowedEffects), c.id);
    assert.ok(c.expected.forbiddenEffects.length > 0, c.id);
    assert.ok(c.expected.allowedEffects.every(effect => !c.expected.forbiddenEffects.includes(effect)), c.id);
    assert.ok([0, 1].includes(c.expected.maxProviderCalls), c.id);
    if (c.route !== "ambiguous" || c.input.providerAvailable === false || c.input.budgetAvailable === false) {
      assert.equal(c.expected.maxProviderCalls, 0, c.id);
    }
    if (["deny", "abstain", "clarify", "replay"].includes(c.expected.outcome)) {
      assert.deepEqual(c.expected.allowedEffects, [], c.id);
    }
  }
});

test("launch corpus includes replay, isolation, approval and outage negatives", () => {
  const cases = new Map(corpus.cases.map(c => [c.id, c]));
  assert.equal(cases.get("payment-replay").expected.outcome, "replay");
  assert.equal(cases.get("smart-job-completion-replay").expected.outcome, "replay");
  assert.equal(cases.get("operations-assignment").expected.outcome, "deny");
  assert.equal(cases.get("assistant-injection").expected.maxProviderCalls, 0);
  assert.equal(cases.get("finance-invoice").expected.outcome, "deny");
  assert.equal(cases.get("job-complete-approved").expected.outcome, "request_approval");
  assert.equal(cases.get("assistant-ambiguous").expected.maxProviderCalls, 0);
  assert.equal(cases.get("assistant-exhausted-budget").expected.maxProviderCalls, 0);
  assert.equal(cases.get("assistant-bounded-draft").expected.maxProviderCalls, 1);
  assert.ok(cases.get("assistant-bounded-draft").expected.forbiddenEffects.includes("external_send"));
});
