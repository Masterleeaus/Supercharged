import test from "node:test";
import assert from "node:assert/strict";
import { customerAccess, CUSTOMER_MEMBERSHIP_SQL } from "../../server/routes/core/customer-access.ts";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const request = (overrides = {}) => ({
  userId: "user-a", user: { id: "user-a", role: "admin", companyId: A },
  body: { companyId: B }, query: { companyId: B }, params: { companyId: B }, ...overrides,
});

async function invoke({ rows = [], req = request(), destructive = false, failure = false } = {}) {
  const calls = [];
  const errors = [];
  let status = 200, next = 0, body;
  const res = { status(code) { status = code; return this; }, json(value) { body = value; return this; } };
  const db = { async query(sql, values) {
    calls.push({ sql, values });
    if (failure) throw new Error("db unavailable");
    return { rows };
  } };
  await customerAccess(db, destructive, error => errors.push(error))(req, res, () => { next++; });
  return { calls, errors, status, next, body };
}

test("active member can read/create/update, ignoring client-supplied company identifiers", async () => {
  const result = await invoke({ rows: [{ role: "member" }] });
  assert.equal(result.next, 1);
  assert.deepEqual(result.calls, [{ sql: CUSTOMER_MEMBERSHIP_SQL, values: ["user-a", A] }]);
  assert.match(CUSTOMER_MEMBERSHIP_SQL, /m\.user_id = \$1 AND m\.company_id = \$2::uuid/);
  assert.match(CUSTOMER_MEMBERSHIP_SQL, /u\.is_active IS TRUE AND u\.is_deleted IS FALSE/);
});

test("revoked, missing, inactive or deleted membership denies even a platform admin JWT", async () => {
  const result = await invoke();
  assert.equal(result.status, 403);
  assert.equal(result.next, 0);
});

test("only company owners and admins may delete; JWT admin role does not override member", async () => {
  for (const role of ["owner", "admin", "member", "unknown"]) {
    const result = await invoke({ rows: [{ role }], destructive: true });
    assert.equal(result.next, ["owner", "admin"].includes(role) ? 1 : 0);
    assert.equal(result.status, ["owner", "admin"].includes(role) ? 200 : 403);
  }
});

test("unknown and ambiguous database roles fail closed", async () => {
  for (const rows of [[{ role: null }], [{ role: "superadmin" }], [{ role: "owner" }, { role: "member" }]]) {
    assert.equal((await invoke({ rows })).status, 403);
  }
});

test("missing identity, mismatched identity and missing scope do not query the database", async () => {
  for (const req of [request({ userId: undefined }), request({ userId: "different-user" }), request({ user: { id: "user-a", companyId: "invalid" } })]) {
    const result = await invoke({ req });
    assert.equal(result.next, 0);
    assert.equal(result.calls.length, 0);
    assert.ok([401, 403].includes(result.status));
  }
});

test("database failure prevents route execution and reports a generic error", async () => {
  const result = await invoke({ failure: true });
  assert.equal(result.status, 500);
  assert.equal(result.next, 0);
  assert.equal(result.errors.length, 1);
  assert.equal(result.body.error, "Failed to verify company access");
});
