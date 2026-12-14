/**
 * Tests for server/routes/active-company.ts, the rules behind sign-in, refresh and
 * POST /api/auth/switch-company (#471 phase 2), plus checks that the routes use them.
 * Run: node --test --experimental-transform-types tests/routes/active-company.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  canUseCompany, chooseActiveCompany, membershipCompanyIds, normaliseCompanyId, refreshCompanyDecision,
} from '../../server/routes/active-company.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const m = (companyId, createdAt) => ({ companyId, createdAt });
const read = (rel) => readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');

test('company ids are checked and lower-cased; junk is ignored', () => {
  assert.equal(normaliseCompanyId(A.toUpperCase()), A);
  for (const bad of [undefined, null, '', 'not-a-uuid', 42, {}]) assert.equal(normaliseCompanyId(bad), null);
  assert.deepEqual(membershipCompanyIds([m('junk'), m(B, '2026-02-01'), m(A, '2026-01-01'), m(A.toUpperCase(), '2026-03-01')]), [A, B]);
});

test('one membership is chosen automatically', () => {
  assert.equal(chooseActiveCompany({ memberships: [m(A)], lastUsed: null }), A);
});

test('with several, the last one used is the default', () => {
  assert.equal(chooseActiveCompany({ memberships: [m(A, '2026-01-01'), m(B, '2026-02-01')], lastUsed: B }), B);
});

test('with several and no valid last used, the oldest membership is chosen', () => {
  assert.equal(chooseActiveCompany({ memberships: [m(B, '2026-02-01'), m(A, '2026-01-01')], lastUsed: C }), A);
});

test('a user with no membership rows keeps their current company, or none', () => {
  assert.equal(chooseActiveCompany({ memberships: [], lastUsed: A }), A);
  assert.equal(chooseActiveCompany({ memberships: [], lastUsed: null }), null);
});

test('switching to a company you do not belong to fails', () => {
  assert.equal(canUseCompany({ memberships: [m(A), m(B)], lastUsed: A, companyId: C }), false);
  assert.equal(canUseCompany({ memberships: [m(A)], lastUsed: C, companyId: C }), false, 'users.company_id alone is not enough once memberships exist');
  assert.equal(canUseCompany({ memberships: [], lastUsed: A, companyId: B }), false);
  assert.equal(canUseCompany({ memberships: [m(A)], lastUsed: A, companyId: 'junk' }), false);
});

test('switching to a company you belong to is allowed', () => {
  assert.equal(canUseCompany({ memberships: [m(A), m(B)], lastUsed: A, companyId: B.toUpperCase() }), true);
  assert.equal(canUseCompany({ memberships: [], lastUsed: A, companyId: A }), true);
});

test('a refresh keeps the company its token is bound to', () => {
  assert.deepEqual(
    refreshCompanyDecision({ memberships: [m(A), m(B)], lastUsed: A, tokenCompanyId: B }),
    { ok: true, companyId: B, bindToken: false },
  );
});

test('removing a membership ends access on the next refresh', () => {
  assert.deepEqual(refreshCompanyDecision({ memberships: [m(A)], lastUsed: A, tokenCompanyId: B }), { ok: false });
  assert.deepEqual(refreshCompanyDecision({ memberships: [], lastUsed: null, tokenCompanyId: B }), { ok: false });
});

test('a refresh token from before this change is bound to the sign-in company', () => {
  assert.deepEqual(
    refreshCompanyDecision({ memberships: [m(A), m(B)], lastUsed: B, tokenCompanyId: null }),
    { ok: true, companyId: B, bindToken: true },
  );
  assert.deepEqual(
    refreshCompanyDecision({ memberships: [], lastUsed: null, tokenCompanyId: null }),
    { ok: true, companyId: null, bindToken: false },
  );
});

test('sign-in, refresh and switch use the rules, not users.company_id directly', () => {
  const routes = read('server/routes/auth-routes.ts');
  assert.ok(!/generateShortAccessToken\(user\.id, user\.role, user\.companyId\)\s*;\s*\r?\n\s*\r?\n\s*const userAgent[\s\S]{0,400}\/api\/auth\/login/.test(routes));
  // Password login and the two-step check both finish through issueLoginSession (#471 phase 4), via the
  // two-step flow's issueSession dependency.
  assert.match(routes, /return finishPasswordLogin\(ctx, req, res, user\);/);
  assert.match(read('server/routes/two-step-routes.ts'), /issueSession: async \(user\) => \(\{ \.\.\.\(await issueLoginSession\(ctx, req, res, user as User\)\) \}\)/);
  const session = read('server/routes/auth-session.ts');
  assert.match(session, /const activeCompanyId = await resolveLoginCompany\(db, user\);/);
  assert.match(session, /generateShortAccessToken\(user\.id, user\.role, activeCompanyId\)/);
  assert.match(session, /companyId: activeCompanyId,/);
  assert.match(routes, /const company = await resolveRefreshCompany\(db, user, tokenRecord, credentials\);/);
  assert.match(routes, /code: "COMPANY_ACCESS_ENDED"/);
  assert.match(routes, /generateShortAccessToken\(user\.id, user\.role, company\.companyId\)/);
  assert.match(routes, /registerAuthCompanyRoutes\(router, ctx\);/);

  const company = read('server/routes/auth-company-routes.ts');
  assert.match(company, /router\.post\("\/api\/auth\/switch-company", authenticateToken, strictRateLimiter,/);
  assert.match(company, /router\.get\("\/api\/auth\/companies", authenticateToken,/);
  assert.match(company, /if \(!canUseCompany\(\{ memberships, lastUsed: user\.companyId, companyId \}\)\)/);
  // The company comes from the request body only after the membership check; the token is signed with it.
  assert.match(company, /generateShortAccessToken\(user\.id, user\.role, companyId\)/);
  assert.match(company, /companyId,\s*\r?\n\s*\}\);/);
});

test('the backfill migration is listed, additive and journalled', () => {
  const sql = read('migrations/0040_backfill_user_company_memberships.sql');
  assert.match(sql, /ON CONFLICT \(user_id, company_id\) DO NOTHING/);
  assert.ok(!/\b(DELETE|UPDATE|DROP|TRUNCATE)\b/i.test(sql.replace(/--.*$/gm, '')));
  assert.match(read('scripts/run-safe-migration.mjs'), /\{ file: '0040_backfill_user_company_memberships\.sql', required: true \}/);
  const journal = JSON.parse(read('migrations/meta/_journal.json'));
  assert.ok(journal.entries.some((e) => e.tag === '0040_backfill_user_company_memberships'));
  journal.entries.forEach((e, i) => assert.equal(e.idx, i));
});
