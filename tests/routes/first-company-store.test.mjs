// Issue #697: a new account gets its own company, as owner, in one transaction, and only once.
// These tests drive the store with a fake client that records statements. The same function runs against
// real PostgreSQL in tests/postgres/tenant-postgres-first-company.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AUDIT_COMPANY_CREATED_SQL,
  COMPANY_NAME_MAX_LENGTH,
  FIRST_MEMBERSHIP_SQL,
  INSERT_COMPANY_SQL,
  INSERT_OWNER_SQL,
  INVITATIONS_TABLE_SQL,
  LOCK_USER_SQL,
  OPEN_INVITATION_SQL,
  SET_LAST_USED_COMPANY_SQL,
  cleanCompanyName,
  createFirstCompany,
  defaultCompanyName,
} from '../../server/routes/first-company-store.ts';

const COMPANY = '33333333-3333-4333-8333-333333333333';

function fakeClient({ user = { id: 'u1', name: 'Sam Lee', email: 'sam@example.test', company: null, companyId: null },
  membership = null, invitationsTable = true, invited = false, failOn = null } = {}) {
  const calls = [];
  return {
    calls,
    texts: () => calls.map((c) => c.text),
    async query(text, params = []) {
      calls.push({ text, params });
      if (failOn && text === failOn) throw new Error('boom');
      if (text === LOCK_USER_SQL) return { rows: user ? [user] : [] };
      if (text === FIRST_MEMBERSHIP_SQL) return { rows: membership ? [{ companyId: membership }] : [] };
      if (text === INVITATIONS_TABLE_SQL) return { rows: [{ present: invitationsTable }] };
      if (text === OPEN_INVITATION_SQL) return { rows: [{ invited }] };
      if (text === INSERT_COMPANY_SQL) return { rows: [{ id: COMPANY }] };
      return { rows: [] };
    },
  };
}

test('a user with no company gets one, as owner, with an audit record, in one transaction', async () => {
  const client = fakeClient();
  const result = await createFirstCompany(client, { userId: 'u1', companyName: '  Lee   Cleaning ', ipAddress: '10.0.0.1', userAgent: 'test' });
  assert.deepEqual(result, { status: 'created', companyId: COMPANY, name: 'Lee Cleaning' });
  assert.deepEqual(client.texts(), [
    'BEGIN', LOCK_USER_SQL, FIRST_MEMBERSHIP_SQL, INVITATIONS_TABLE_SQL, OPEN_INVITATION_SQL,
    INSERT_COMPANY_SQL, INSERT_OWNER_SQL, SET_LAST_USED_COMPANY_SQL, AUDIT_COMPANY_CREATED_SQL, 'COMMIT',
  ]);
  const byText = new Map(client.calls.map((c) => [c.text, c.params]));
  assert.deepEqual(byText.get(INSERT_COMPANY_SQL), ['Lee Cleaning']);
  assert.deepEqual(byText.get(INSERT_OWNER_SQL), ['u1', COMPANY]);
  assert.match(INSERT_OWNER_SQL, /'owner'/);
  assert.deepEqual(byText.get(SET_LAST_USED_COMPANY_SQL), ['u1', COMPANY]);
  const audit = byText.get(AUDIT_COMPANY_CREATED_SQL);
  assert.deepEqual(audit.slice(0, 4), ['u1', COMPANY, '10.0.0.1', 'test']);
  assert.deepEqual(JSON.parse(audit[4]), { name: 'Lee Cleaning', role: 'owner', reason: 'first_company' });
  assert.match(AUDIT_COMPANY_CREATED_SQL, /'company\.created'/);
  assert.match(LOCK_USER_SQL, /FOR UPDATE/);
});

test('a user who already belongs to a company gets no second one', async () => {
  const client = fakeClient({ membership: COMPANY });
  assert.deepEqual(await createFirstCompany(client, { userId: 'u1' }), { status: 'existing', companyId: COMPANY });
  assert.deepEqual(client.texts(), ['BEGIN', LOCK_USER_SQL, FIRST_MEMBERSHIP_SQL, 'ROLLBACK']);
});

test('a company kept in users.company_id from before memberships counts as existing', async () => {
  const client = fakeClient({ user: { id: 'u1', name: 'Sam', email: 's@example.test', companyId: COMPANY } });
  assert.deepEqual(await createFirstCompany(client, { userId: 'u1' }), { status: 'existing', companyId: COMPANY });
  assert.ok(!client.texts().includes(INSERT_COMPANY_SQL));
});

test('a user with an open invitation is left to accept it instead of getting an empty company', async () => {
  const client = fakeClient({ invited: true });
  assert.deepEqual(await createFirstCompany(client, { userId: 'u1' }), { status: 'invited' });
  assert.equal(client.texts().at(-1), 'ROLLBACK');
  assert.ok(!client.texts().includes(INSERT_COMPANY_SQL));
  assert.deepEqual(client.calls.find((c) => c.text === OPEN_INVITATION_SQL).params, ['sam@example.test']);
});

test('without the invitations table the company is still created', async () => {
  const client = fakeClient({ invitationsTable: false });
  assert.equal((await createFirstCompany(client, { userId: 'u1' })).status, 'created');
  assert.ok(!client.texts().includes(OPEN_INVITATION_SQL));
});

test('an unknown user changes nothing', async () => {
  const client = fakeClient({ user: null });
  assert.deepEqual(await createFirstCompany(client, { userId: 'nobody' }), { status: 'no_user' });
  assert.deepEqual(client.texts(), ['BEGIN', LOCK_USER_SQL, 'ROLLBACK']);
});

test('if any step fails, everything rolls back and the error is raised', async () => {
  for (const failOn of [INSERT_OWNER_SQL, SET_LAST_USED_COMPANY_SQL, AUDIT_COMPANY_CREATED_SQL]) {
    const client = fakeClient({ failOn });
    await assert.rejects(createFirstCompany(client, { userId: 'u1' }), /boom/);
    assert.equal(client.texts().at(-1), 'ROLLBACK', failOn);
    assert.ok(!client.texts().includes('COMMIT'), failOn);
  }
});

test('company names are trimmed and limited; a default comes from the profile or the person', () => {
  assert.equal(cleanCompanyName('  A   B  '), 'A B');
  assert.equal(cleanCompanyName(''), null);
  assert.equal(cleanCompanyName('   '), null);
  assert.equal(cleanCompanyName(42), null);
  assert.equal(cleanCompanyName('x'.repeat(COMPANY_NAME_MAX_LENGTH)), 'x'.repeat(COMPANY_NAME_MAX_LENGTH));
  assert.equal(cleanCompanyName('x'.repeat(COMPANY_NAME_MAX_LENGTH + 1)), null);
  assert.equal(defaultCompanyName({ name: 'Sam Lee', company: 'Lee Pools' }), 'Lee Pools');
  assert.equal(defaultCompanyName({ name: 'Sam Lee', company: '' }), "Sam Lee's company");
  assert.equal(defaultCompanyName({ name: '' }), 'My company');
  assert.ok(defaultCompanyName({ name: 'y'.repeat(300) }).length <= COMPANY_NAME_MAX_LENGTH);
});

test('registration and every sign-in give a company-less account its company before the session is issued', () => {
  const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
  const routes = read('server/routes/auth-routes.ts');
  const register = routes.slice(routes.indexOf('router.post("/api/auth/register"'), routes.indexOf('// ADMIN USER CREATION'));
  const ensure = register.indexOf('await ensureFirstCompany(db, user.id, req, companyName);');
  const session = register.indexOf('res.json(await issueLoginSession(ctx, req, res, signedIn!));');
  assert.ok(ensure > 0 && session > ensure, 'registration creates the company, then issues a session bound to it');
  assert.doesNotMatch(register, /generateShortAccessToken\(user\.id, user\.role, user\.companyId\)/);
  const login = read('server/routes/auth-session.ts');
  assert.match(login, /if \(!activeCompanyId\) \{[\s\S]*await ensureFirstCompany\(db, user\.id, req\);/);
});
