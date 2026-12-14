import test from "node:test";
import assert from "node:assert/strict";
import { recordCustomerMutation, CUSTOMER_AUDIT_SQL } from "../../server/routes/core/customer-audit.ts";

const company = "11111111-1111-4111-8111-111111111111";
const row = { id: "customer-1", email: "private@example.test", notes: "private" };

test("all six mutations append only identifiers and tenant metadata to the canonical audit log", async () => {
  for (const resource of ["client", "property"]) {
    for (const verb of ["create", "update", "delete"]) {
      const calls = [];
      const client = { async query(sql, values) { calls.push([sql, values]); return { rows: [] }; } };
      const action = resource + "." + verb;
      assert.equal(await recordCustomerMutation(client, "actor-1", company, action, row), row);
      assert.deepEqual(calls, [[CUSTOMER_AUDIT_SQL, [company, "actor-1", action, resource, row.id, JSON.stringify({ companyId: company })]]]);
      assert.ok(!JSON.stringify(calls).includes(row.email));
    }
  }
});

test("not-found mutations produce no audit record", async () => {
  const client = { async query() { assert.fail("unexpected audit"); } };
  assert.equal(await recordCustomerMutation(client, "actor-1", company, "client.delete", null), null);
});

test("missing actor fails closed before the insert", async () => {
  const client = { async query() { assert.fail("unexpected audit"); } };
  await assert.rejects(recordCustomerMutation(client, undefined, company, "client.create", row), /requires actor/);
});

test("audit database failure propagates instead of allowing success or disguising an audit FK as a business conflict", async () => {
  const cause = Object.assign(new Error("audit failure"), { code: "23503" });
  const client = { async query() { throw cause; } };
  await assert.rejects(recordCustomerMutation(client, "actor-1", company, "client.create", row), e => e.message === "Customer mutation audit failed" && e.cause === cause && e.code === undefined);
});
