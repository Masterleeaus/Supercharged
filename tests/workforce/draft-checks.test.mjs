/**
 * Tests for server/workforce/runtime/draft-checks.ts (ported from the Titan Assurance donor).
 * Pure functions, no model call, no database. Run:
 *   node --test --experimental-transform-types tests/workforce/draft-checks.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RULE_PACKS,
  checkDraftFacts,
  getPath,
  resolveRulePack,
  validateCandidate,
  validateStructuredResponse,
} from '../../server/workforce/runtime/draft-checks.ts';

const codes = (result) => result.findings.map((f) => f.code);

const goodAnswer = {
  answer: 'Quote is $420',
  confidence: 0.8,
  claims: [{ text: 'Two hours labour', evidence_ids: ['e1'] }],
  evidence: [{ id: 'e1', source: 'job card' }],
  risks: [],
  assumptions: [],
};

test('a clean field service quote passes', () => {
  const result = checkDraftFacts(
    { quote_amount: 420, discount_percent: 10, scheduled_start_at: '2026-12-20T09:00:00+11:00', scheduled_end_at: '2026-12-20T11:00:00+11:00' },
    'field_home_services.v1',
  );
  assert.equal(result.status, 'passed');
  assert.equal(result.hardFailures, 0);
  assert.equal(result.rulePackKey, 'field_home_services.v1');
  assert.equal(result.rulePackVersion, '1.0.0');
});

test('negative amounts, a discount over 100 and a non-number are refused', () => {
  const result = checkDraftFacts({ quote_amount: -5, discount_percent: 120, quantity: 'lots' }, 'field_home_services.v1');
  assert.equal(result.status, 'failed');
  assert.deepEqual(codes(result).sort(), ['context_numeric_invalid', 'context_numeric_maximum', 'context_numeric_minimum']);
  const min = result.findings.find((f) => f.code === 'context_numeric_minimum');
  assert.deepEqual(min.metadata, { actual: -5, minimum: 0 });
});

test('numeric strings are read as numbers, as in the donor', () => {
  assert.equal(checkDraftFacts({ quote_amount: '420.50' }, 'field_home_services.v1').status, 'passed');
  assert.deepEqual(codes(checkDraftFacts({ quote_amount: '-1' }, 'field_home_services.v1')), ['context_numeric_minimum']);
});

test('missing fields are skipped, not failed', () => {
  assert.equal(checkDraftFacts({}, 'booking_hire.v1').status, 'passed');
});

test('an end before its start is refused, and an unreadable date is flagged', () => {
  const late = checkDraftFacts({ hire_start_at: '2026-12-21T09:00:00Z', hire_end_at: '2026-12-20T09:00:00Z' }, 'booking_hire.v1');
  assert.deepEqual(codes(late), ['context_date_order_invalid']);
  const bad = checkDraftFacts({ hire_start_at: 'next tuesday-ish', hire_end_at: '2026-12-20T09:00:00Z' }, 'booking_hire.v1');
  assert.deepEqual(codes(bad), ['context_date_invalid']);
  // Numbers are epoch seconds.
  const epoch = checkDraftFacts({ hire_start_at: 1797000000, hire_end_at: 1797003600 }, 'booking_hire.v1');
  assert.equal(epoch.status, 'passed');
});

test('dot paths reach nested values', () => {
  assert.equal(getPath({ job: { quote: { amount: 3 } } }, 'job.quote.amount'), 3);
  assert.equal(getPath({ job: null }, 'job.quote'), undefined);
  assert.equal(getPath({ a: 1 }, 'b'), undefined);
});

test('structured answers: missing keys, bad confidence and claims without evidence', () => {
  assert.equal(validateStructuredResponse(goodAnswer, { requireEvidenceForClaims: true }).status, 'passed');
  const broken = validateStructuredResponse(
    { answer: 'x', confidence: 1.5, claims: [{ evidence_ids: ['nope'] }], evidence: 'not a list', _parse_error: 'bad json' },
    { requireEvidenceForClaims: true },
  );
  assert.deepEqual(codes(broken).sort(), [
    'claim_without_evidence',
    'confidence_out_of_range',
    'provider_response_parse_error',
    'schema_invalid_type',
    'schema_missing_key',
    'schema_missing_key',
  ]);
});

test('validateCandidate adds the answer\'s own numeric limits', () => {
  const rules = RULE_PACKS['core.v1'].rules;
  const result = validateCandidate({ ...goodAnswer, confidence: -0.2 }, rules);
  assert.deepEqual(codes(result).sort(), ['confidence_out_of_range', 'numeric_minimum']);
});

test('checkDraftFacts checks the structured answer when one is given', () => {
  const result = checkDraftFacts({ rate: 50 }, 'booking_hire.v1', { ...goodAnswer, claims: [{ evidence_ids: [] }] });
  assert.deepEqual(codes(result), ['claim_without_evidence']);
});

test('external declarative rules cover every donor operator', () => {
  const pack = {
    key: 'custom.v1',
    version: '0.1.0',
    rules: {
      externalRuleSource: { sourceKey: 'au-consumer', jurisdiction: 'AU', version: '2026.1' },
      externalRules: [
        { id: 'abn', operator: 'required', field: 'customer.abn' },
        { operator: 'non_negative', field: 'deposit' },
        { operator: 'range', field: 'gst_percent', min: 10, max: 10 },
        { operator: 'equals', field: 'currency', value: 'AUD' },
        { operator: 'in', field: 'state', values: ['VIC', 'NSW'] },
        { operator: 'date_order', start: 'from', end: 'to' },
        { operator: 'guess', field: 'x', severity: 'soft' },
      ],
    },
  };
  const failing = checkDraftFacts(
    { customer: { abn: '' }, deposit: -1, gst_percent: 15, currency: 'USD', state: 'QLD', from: '2026-12-02', to: '2026-12-01', x: 1 },
    pack,
  );
  assert.deepEqual(codes(failing), [
    'external_required',
    'external_non_negative',
    'external_range',
    'external_equals',
    'external_in',
    'external_date_order',
    'external_unknown_operator',
  ]);
  assert.equal(failing.hardFailures, 6, 'the soft unknown operator does not count as a hard failure');
  assert.equal(failing.findings[0].metadata.rule_id, 'abn');
  assert.equal(failing.findings[0].metadata.jurisdiction, 'AU');

  const passing = checkDraftFacts(
    { customer: { abn: '12 345 678 901' }, deposit: 0, gst_percent: 10, currency: 'AUD', state: 'VIC', from: '2026-12-01', to: '2026-12-02' },
    { ...pack, rules: { ...pack.rules, externalRules: pack.rules.externalRules.slice(0, 6) } },
  );
  assert.equal(passing.status, 'passed');
});

test('rule packs resolve by key, case and spaces ignored, and unknown keys throw', () => {
  assert.equal(resolveRulePack(' Facilities.V1 ').key, 'facilities.v1');
  assert.throws(() => resolveRulePack('plumbing.v9'), /unknown_rule_pack/);
  assert.equal(Object.keys(RULE_PACKS).length, 9);
});
