#!/usr/bin/env node
// Intelligence replay runner for #737.
//
// Reads tests/intelligence-eval/replay-corpus.json and, when given observations
// from a real mounted run, reports the share of requests answered with zero
// model calls and fails when a deterministic-supported request makes a model call.
//
// Without --observations the runner only reports DECLARED coverage from the corpus.
// It never measures routing and never calls a model. Built-ins only.
//
// Usage:
//   node scripts/eval-intelligence.mjs [--corpus <file>] [--observations <file>] [--out <file>]

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_CORPUS = resolve(ROOT, "tests/intelligence-eval/replay-corpus.json");
export const DEFAULT_OUT = resolve(ROOT, "docs/generated/intelligence-eval-report.md");

const KNOWN_OUTCOMES = new Set(["apply_defaults", "resolve", "suggest", "apply", "request_approval", "replay", "deny", "clarify", "draft"]);

// Counting tripwire for a provider transport. A mounted run can wrap its transport
// with this to count dispatches without ever sending anything.
export function createTripwire() {
  const state = { calls: 0 };
  return {
    state,
    transport() {
      state.calls += 1;
      throw new Error("tripwire: model call attempted during replay");
    },
  };
}

// Pure validation of the corpus. Returns a list of problems (empty when valid).
export function validateCorpus(corpus) {
  const problems = [];
  if (corpus.schemaVersion !== 1) problems.push("schemaVersion must be 1");
  if (!Array.isArray(corpus.cases) || corpus.cases.length === 0) return [...problems, "cases must be a non-empty array"];
  const seen = new Set();
  for (const c of corpus.cases) {
    const id = c.id;
    if (typeof id !== "string" || !/^[a-z0-9-]+$/.test(id)) problems.push(`bad id: ${id}`);
    if (seen.has(id)) problems.push(`duplicate id: ${id}`);
    seen.add(id);
    if (typeof c.request !== "string" || c.request.length < 5) problems.push(`${id}: request missing`);
    if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(c.request ?? "") || /\+?\d[\d -]{7,}\d/.test(c.request ?? "")) {
      problems.push(`${id}: request contains email or phone-like data`);
    }
    if (!["deterministic", "fallback", "clarify", "refuse"].includes(c.declaredPath)) problems.push(`${id}: bad declaredPath`);
    if (typeof c.deterministicSupported !== "boolean") problems.push(`${id}: deterministicSupported must be boolean`);
    if (c.deterministicSupported && c.declaredPath !== "deterministic") problems.push(`${id}: supported deterministic case must declare deterministic path`);
    if (!KNOWN_OUTCOMES.has(c.expect?.outcome)) problems.push(`${id}: unknown outcome ${c.expect?.outcome}`);
    const max = c.expect?.maxModelCalls;
    if (![0, 1].includes(max)) problems.push(`${id}: maxModelCalls must be 0 or 1`);
    if (c.declaredPath !== "fallback" && max !== 0) problems.push(`${id}: non-fallback case must allow 0 model calls`);
    if (c.declaredPath === "fallback" && max !== 1) problems.push(`${id}: fallback must be bounded to exactly 1 call`);
  }
  return problems;
}

// Score observations against the corpus. An observation is { id, outcome, modelCalls }.
// Cases with no observation stay "unobserved" and are never counted as zero-call.
export function scoreObservations(corpus, observations) {
  const byId = new Map(observations.map(o => [o.id, o]));
  const rows = [];
  for (const c of corpus.cases) {
    const o = byId.get(c.id);
    if (!o) {
      rows.push({ id: c.id, domain: c.domain, supported: c.deterministicSupported, status: "unobserved" });
      continue;
    }
    const problems = [];
    if (!Number.isInteger(o.modelCalls) || o.modelCalls < 0) problems.push("modelCalls not a count");
    else {
      if (c.deterministicSupported && o.modelCalls > 0) problems.push("supported deterministic path made a model call");
      if (o.modelCalls > c.expect.maxModelCalls) problems.push(`exceeded model-call bound ${c.expect.maxModelCalls}`);
    }
    if (o.outcome !== c.expect.outcome) problems.push(`outcome ${o.outcome} != expected ${c.expect.outcome}`);
    rows.push({
      id: c.id,
      domain: c.domain,
      supported: c.deterministicSupported,
      status: problems.length ? "fail" : "pass",
      modelCalls: o.modelCalls,
      problems,
    });
  }
  const observed = rows.filter(r => r.status !== "unobserved");
  const zeroCall = observed.filter(r => r.modelCalls === 0);
  return {
    total: corpus.cases.length,
    observed: observed.length,
    unobserved: rows.length - observed.length,
    zeroCallCount: zeroCall.length,
    zeroCallShare: observed.length ? zeroCall.length / observed.length : null,
    supportedViolations: observed.filter(r => r.supported && r.modelCalls > 0).length,
    failed: rows.filter(r => r.status === "fail").length,
    rows,
  };
}

export function declaredCoverage(corpus) {
  const supported = corpus.cases.filter(c => c.deterministicSupported).length;
  return { total: corpus.cases.length, declaredDeterministic: supported, declaredShare: supported / corpus.cases.length };
}

export function renderReport({ corpus, coverage, result }) {
  const pct = x => (x === null ? "n/a" : `${(x * 100).toFixed(1)}%`);
  const lines = [
    "# Intelligence replay report (generated)",
    "",
    "Generated by `scripts/eval-intelligence.mjs`. Do not edit by hand.",
    "",
    `Corpus: ${corpus.kind} schemaVersion ${corpus.schemaVersion}, ${coverage.total} requests.`,
    "",
    "## Declared coverage (from corpus, not measured)",
    "",
    `- Requests declared deterministic-supported: ${coverage.declaredDeterministic} of ${coverage.total} (${pct(coverage.declaredShare)}).`,
    "",
    "## Measured results",
    "",
  ];
  if (!result) {
    lines.push("No observations supplied. No routing was measured and no model-call share is reported.", "");
  } else {
    lines.push(
      `- Observed requests: ${result.observed} of ${result.total} (unobserved: ${result.unobserved}).`,
      `- Answered with zero model calls: ${result.zeroCallCount} of ${result.observed} (${pct(result.zeroCallShare)}).`,
      `- Supported deterministic requests that made a model call: ${result.supportedViolations}.`,
      `- Failed cases: ${result.failed}.`,
      "",
      "| id | domain | supported | status | model calls | problems |",
      "| --- | --- | --- | --- | --- | --- |",
      ...result.rows.map(r => `| ${r.id} | ${r.domain} | ${r.supported} | ${r.status} | ${r.modelCalls ?? "-"} | ${(r.problems ?? []).join("; ") || "-"} |`),
      "",
    );
  }
  return lines.join("\n");
}

function parseArgs(argv) {
  const args = { corpus: DEFAULT_CORPUS, observations: null, out: DEFAULT_OUT };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key === "--corpus") args.corpus = resolve(value);
    else if (key === "--observations") args.observations = resolve(value);
    else if (key === "--out") args.out = resolve(value);
    else throw new Error(`unknown argument: ${key}`);
  }
  return args;
}

export function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const corpus = JSON.parse(readFileSync(args.corpus, "utf8"));
  const problems = validateCorpus(corpus);
  if (problems.length) {
    console.error(problems.join("\n"));
    return 1;
  }
  let result = null;
  if (args.observations) {
    const observations = JSON.parse(readFileSync(args.observations, "utf8"));
    if (!Array.isArray(observations)) throw new Error("observations must be a JSON array");
    result = scoreObservations(corpus, observations);
  }
  const report = renderReport({ corpus, coverage: declaredCoverage(corpus), result });
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, report);
  console.log(`wrote ${args.out}`);
  if (result) console.log(`zero-call share ${result.zeroCallCount}/${result.observed}; failed ${result.failed}`);
  return result && result.failed > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main();
}
