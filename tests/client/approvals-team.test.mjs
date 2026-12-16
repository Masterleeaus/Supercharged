// Agent Team requests on the approvals screen (issue 489): pure helpers only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TEAM_LIMIT_PATH,
  MAX_OWNER_ONLY_ABOVE_CENTS,
  teamDecisionPath,
  parseTeamLimit,
  dollarsToCents,
  formatCents,
  teamRefusalOf,
  teamNameKey,
  teamRequestAmountCents,
} from '../../client/src/lib/team-approvals.ts';

test('decision paths use the team routes and refuse ids the server would refuse', () => {
  assert.equal(teamDecisionPath('ap-1', 'approve'), '/api/approvals/ap-1/team-approve');
  assert.equal(teamDecisionPath('AB12-cd', 'reject'), '/api/approvals/AB12-cd/team-reject');
  for (const bad of ['', '../x', 'a b', 'a_b', 'x'.repeat(65), null, 7]) {
    assert.throws(() => teamDecisionPath(bad, 'approve'), /Invalid approval id/);
  }
  assert.equal(TEAM_LIMIT_PATH, '/api/approvals/team-limit');
});

test('the limit answer is read strictly', () => {
  assert.deepEqual(parseTeamLimit({ limit: { ownerOnlyAboveCents: 100000, revision: null } }), { ownerOnlyAboveCents: 100000, revision: null });
  assert.deepEqual(parseTeamLimit({ limit: { ownerOnlyAboveCents: 0, revision: 3 } }), { ownerOnlyAboveCents: 0, revision: 3 });
  for (const bad of [
    null, {}, { limit: null },
    { limit: { ownerOnlyAboveCents: '100', revision: null } },
    { limit: { ownerOnlyAboveCents: -1, revision: null } },
    { limit: { ownerOnlyAboveCents: 1.5, revision: null } },
    { limit: { ownerOnlyAboveCents: MAX_OWNER_ONLY_ABOVE_CENTS + 1, revision: null } },
    { limit: { ownerOnlyAboveCents: 1, revision: 0 } },
    { limit: { ownerOnlyAboveCents: 1, revision: '2' } },
    { limit: { ownerOnlyAboveCents: 1 } },
  ]) assert.throws(() => parseTeamLimit(bad), /Malformed team limit/);
});

test('typed dollar amounts become exact cents, and typos are refused', () => {
  assert.equal(dollarsToCents('1000'), 100000);
  assert.equal(dollarsToCents('$1,000'), 100000);
  assert.equal(dollarsToCents(' 2500.5 '), 250050);
  assert.equal(dollarsToCents('2500.05'), 250005);
  assert.equal(dollarsToCents('0'), 0);
  assert.equal(dollarsToCents('1000000000'), null, 'ten digits is above the server cap');
  assert.equal(dollarsToCents('999999999.99'), 99999999999);
  for (const bad of ['', 'abc', '-5', '1.234', '1e3', '10 000', '.5', '1..2', null]) {
    assert.equal(dollarsToCents(bad), null, String(bad));
  }
});

test('amounts are shown as plain dollars', () => {
  assert.equal(formatCents(100000), '$1,000');
  assert.equal(formatCents(250050), '$2,500.50');
  assert.equal(formatCents(5), '$0.05');
  assert.equal(formatCents(-1), '');
  assert.equal(formatCents(1.5), '');
});

test('refusals map from the stable code, never from the message text', () => {
  const err = (code, message = 'x') => Object.assign(new Error(message), { data: { code, error: message } });
  assert.equal(teamRefusalOf(err('owner_required')), 'ownerRequired');
  assert.equal(teamRefusalOf(err('forbidden')), 'forbidden');
  assert.equal(teamRefusalOf(err('not_pending')), 'notPending');
  assert.equal(teamRefusalOf(err('conflict')), 'conflict');
  assert.equal(teamRefusalOf(err('toString')), 'unknown');
  assert.equal(teamRefusalOf(err(undefined, 'Only the company owner can approve this amount')), 'unknown');
  assert.equal(teamRefusalOf(new Error('plain')), 'unknown');
  assert.equal(teamRefusalOf(null), 'unknown');
});

test('team names use the MVP labels and a generic label otherwise', () => {
  assert.equal(teamNameKey('finance-admin'), 'approvals.team.names.finance-admin');
  assert.equal(teamNameKey('sales'), 'approvals.team.names.sales');
  assert.equal(teamNameKey('growth'), 'approvals.team.names.other');
  assert.equal(teamNameKey('__proto__'), 'approvals.team.names.other');
});

test('the shown amount follows the same rule as the server: one clear value or none', () => {
  assert.equal(teamRequestAmountCents({ amountCents: 50000 }), 50000);
  assert.equal(teamRequestAmountCents({ amount_cents: 70000 }), 70000);
  assert.equal(teamRequestAmountCents({ amountCents: 5, amount_cents: 5 }), 5);
  assert.equal(teamRequestAmountCents({ amountCents: 5, amount_cents: 6 }), null);
  assert.equal(teamRequestAmountCents({ amountCents: '5' }), null);
  assert.equal(teamRequestAmountCents({ amountCents: -1 }), null);
  assert.equal(teamRequestAmountCents({}), null);
  assert.equal(teamRequestAmountCents(null), null);
});

test('the screen sends team requests to the team routes and shows the limit card', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync(new URL('../../client/src/pages/Approvals.tsx', import.meta.url), 'utf8');
  assert.match(page, /item\.teamId \? decideTeamApproval\(item\.id, "approve"\) : approveApproval\(item\.id\)/);
  assert.match(page, /item\.teamId \? decideTeamApproval\(item\.id, "reject", reason\) : rejectApproval\(item\.id, reason\)/);
  assert.match(page, /<TeamLimitCard \/>/);
  const en = JSON.parse(readFileSync(new URL('../../client/src/i18n/locales/en.json', import.meta.url), 'utf8'));
  for (const key of ['ownerRequired', 'forbidden', 'notFound', 'notTeam', 'notPending', 'conflict', 'invalid']) {
    assert.equal(typeof en.approvals.team.refusal[key], 'string', key);
    assert.equal(typeof en.approvals.team.limit.refusal[key], 'string', key);
  }
});
