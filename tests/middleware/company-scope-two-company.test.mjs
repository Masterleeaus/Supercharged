import test from 'node:test';
import assert from 'node:assert/strict';

// Two-company negative tests for server-derived tenant context (#471).
// The company id must come only from the authenticated user (req.user.companyId).
// Values sent by the client (body, query, params, headers) must never change it.
// No database and no network: the middleware under test is pure.

const { getCompanyScope, requireCompanyScope, CompanyScopeError } =
  await import('../../server/middleware/company-scope.ts');

const COMPANY_A = '11111111-2222-4333-8444-555555555555';
const COMPANY_B = '66666666-7777-4888-8999-aaaaaaaaaaaa';

function makeReq({ user, body, query, params, headers } = {}) {
  return {
    user,
    body: body ?? {},
    query: query ?? {},
    params: params ?? {},
    headers: headers ?? {},
  };
}

function makeRes() {
  const res = {
    statusCode: 200,
    payload: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.payload = payload;
      return this;
    },
  };
  return res;
}

// Runs the middleware and reports whether it reached next().
function runScope(req) {
  const res = makeRes();
  let nextCalled = false;
  requireCompanyScope()(req, res, () => {
    nextCalled = true;
  });
  return { res, nextCalled };
}

test('getCompanyScope returns the company from the authenticated user', () => {
  const req = makeReq({ user: { id: 'u1', companyId: COMPANY_A } });
  assert.equal(getCompanyScope(req), COMPANY_A);
});

test('getCompanyScope ignores a second company sent in body, query, params or headers', () => {
  const req = makeReq({
    user: { id: 'u1', companyId: COMPANY_A },
    body: { companyId: COMPANY_B, company_id: COMPANY_B },
    query: { companyId: COMPANY_B },
    params: { companyId: COMPANY_B },
    headers: { 'x-company-id': COMPANY_B },
  });
  assert.equal(getCompanyScope(req), COMPANY_A);
});

test('getCompanyScope fails closed when the user has no company', () => {
  const req = makeReq({ user: { id: 'u1' }, body: { companyId: COMPANY_B } });
  assert.throws(() => getCompanyScope(req), CompanyScopeError);
});

test('getCompanyScope fails closed when there is no user at all', () => {
  const req = makeReq({ body: { companyId: COMPANY_B } });
  assert.throws(() => getCompanyScope(req), CompanyScopeError);
});

test('getCompanyScope rejects a non-UUID company claim', () => {
  for (const bad of ['', 'not-a-uuid', COMPANY_A + 'x', 42, null, { id: COMPANY_A }]) {
    const req = makeReq({ user: { id: 'u1', companyId: bad } });
    assert.throws(() => getCompanyScope(req), CompanyScopeError, `accepted ${JSON.stringify(bad)}`);
  }
});

test('requireCompanyScope returns 403 and does not call next when the company is missing', () => {
  const { res, nextCalled } = runScope(makeReq({ user: { id: 'u1' }, body: { companyId: COMPANY_B } }));
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.deepEqual(res.payload, { error: 'Company scope required' });
});

test('requireCompanyScope returns 403 for a malformed company claim', () => {
  const { res, nextCalled } = runScope(makeReq({ user: { id: 'u1', companyId: 'A' } }));
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
});

test('requireCompanyScope pins res.locals.companyId to the user company, not the client value', () => {
  const req = makeReq({
    user: { id: 'u1', companyId: COMPANY_A },
    body: { companyId: COMPANY_B },
    query: { companyId: COMPANY_B },
    headers: { 'x-company-id': COMPANY_B },
  });
  const res = makeRes();
  let seen;
  requireCompanyScope()(req, res, () => {
    seen = res.locals.companyId;
  });
  assert.equal(seen, COMPANY_A);
});

test('two companies: user A and user B each stay in their own company when sending the other id', () => {
  const userA = makeReq({ user: { id: 'a-owner', companyId: COMPANY_A }, body: { companyId: COMPANY_B } });
  const userB = makeReq({ user: { id: 'b-owner', companyId: COMPANY_B }, body: { companyId: COMPANY_A } });
  assert.equal(getCompanyScope(userA), COMPANY_A);
  assert.equal(getCompanyScope(userB), COMPANY_B);
});

test('two companies: a request scoped to A cannot be re-scoped by mutating the body to B', () => {
  const req = makeReq({ user: { id: 'u1', companyId: COMPANY_A }, body: { companyId: COMPANY_A } });
  const { res, nextCalled } = runScope(req);
  assert.equal(nextCalled, true);
  assert.equal(res.locals.companyId, COMPANY_A);
  req.body.companyId = COMPANY_B;
  assert.equal(getCompanyScope(req), COMPANY_A);
});
