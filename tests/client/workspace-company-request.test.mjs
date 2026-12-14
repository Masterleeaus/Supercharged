import test from "node:test";
import assert from "node:assert/strict";
import * as workspace from "../../client/src/lib/workspace-company-request.ts";

const companyA = "12345678-1234-1234-1234-123456789abc";
const companyB = "87654321-1234-1234-1234-123456789abc";
const header = companyId => "Bearer header." + Buffer.from(JSON.stringify({companyId})).toString("base64url") + ".signature";

test("workspace dispatch uses the bearer captured for its rendered company", () => {
  const captured = header(companyA);
  assert.equal(workspace.checkedWorkspaceAuthorization(captured, companyA), captured);
});

test("after switching companies, a newly read or refreshed bearer cannot send an old form", () => {
  assert.throws(() => workspace.checkedWorkspaceAuthorization(header(companyB), companyA), /reload/i);
});

test("missing, malformed and unscoped authorization do not fall back to cookies", () => {
  for (const candidate of [null, "", "Bearer bad", "Bearer header.@@.signature", header(null)]) {
    assert.throws(() => workspace.checkedWorkspaceAuthorization(candidate, companyA), /reload/i);
  }
});
