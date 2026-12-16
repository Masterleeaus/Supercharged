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
  teamLimitQueryKey,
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

test('commas count only when they group whole dollars in threes', () => {
  assert.equal(dollarsToCents('1,000'), 100000);
  assert.equal(dollarsToCents('$12,500.50'), 1250050);
  assert.equal(dollarsToCents('999,999,999.99'), 99999999999);
  assert.equal(dollarsToCents('1,000,000,000'), null, 'above the server cap');
  // Each of these would have saved a different amount if commas were dropped first ($100, $250, ...).
  for (const bad of ['1,00', '$2,50.00', ',100', '100,', '1,,000', '1,0000', '12,34,567', '1000,000', '1,000.5,0', '1,000.123']) {
    assert.equal(dollarsToCents(bad), null, bad);
  }
});

test('the limit cache key is bound to the active company and user', () => {
  assert.deepEqual(teamLimitQueryKey('co-1', 'user-1'), ['approvals', 'team-limit', 'co-1', 'user-1']);
  assert.notDeepEqual(teamLimitQueryKey('co-1', 'user-1'), teamLimitQueryKey('co-2', 'user-1'));
  assert.notDeepEqual(teamLimitQueryKey('co-1', 'user-1'), teamLimitQueryKey('co-1', 'user-2'));
  for (const [co, actor] of [['', 'u'], ['c', ''], [null, 'u'], ['c', undefined]]) {
    assert.throws(() => teamLimitQueryKey(co, actor), /active company and user/);
  }
});

test('switching company or user cancels the limit draft and any save in flight', async () => {
  const { readFileSync } = await import('node:fs');
  const card = readFileSync(new URL('../../client/src/components/approvals/TeamLimitCard.tsx', import.meta.url), 'utf8');
  // A new company or user remounts the editor, dropping its draft.
  assert.match(card, /<TeamLimitEditor key=\{`\$\{active\.id\}:\$\{actorId\}`\} companyId=\{active\.id\} actorId=\{actorId\} \/>/);
  // Cache and requests carry the company and user; the bearer is checked before and after each request.
  assert.match(card, /teamLimitQueryKey\(companyId, actorId\)/);
  assert.match(card, /readTeamLimit\(scope\)/);
  assert.match(card, /saveTeamLimit\(cents, query\.data\?\.revision \?\? null, scope\)/);
  assert.equal((card.match(/verifySession\(\);/g) ?? []).length >= 5, true);
  // A save that finishes after a switch never touches the new screen; a changed session drops the draft.
  assert.match(card, /if \(!alive\.current\) return;/);
  assert.match(card, /setSessionValid\(false\);\n\s+setEditing\(false\);\n\s+setDraft\(""\);/);
  assert.match(card, /window\.addEventListener\("storage", sync\)/);
  assert.doesNotMatch(card, /staleTime: 60_000/);
  const api = readFileSync(new URL('../../client/src/lib/approvals-api.ts', import.meta.url), 'utf8');
  assert.match(api, /apiRequest\("GET", TEAM_LIMIT_PATH, undefined, scope\)/);
  assert.match(api, /apiRequest\("PUT", TEAM_LIMIT_PATH, \{ ownerOnlyAboveCents, expectedRevision \}, scope\)/);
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
