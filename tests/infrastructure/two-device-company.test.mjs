// Licence: original TitanZero test code. No Mastra or VoltAgent source is copied.
// Issue #471, two-device follow-up from PR #634: a user signed in to company A on one device and company B
// on another must be able to work in both. users.company_id only records the company used last, so it can
// no longer decide which company a new record belongs to when the session names a company.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickUserOwnerCompany } from "../../server/infrastructure/database/session-company.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8").replace(/\r\n/g, "\n");
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

test("a member of the session's company owns records there, whatever company they used last", () => {
  assert.equal(pickUserOwnerCompany({ sessionCompanyId: B, memberOfSession: true, storedCompanyId: A }), B);
  assert.equal(pickUserOwnerCompany({ sessionCompanyId: B, memberOfSession: true, storedCompanyId: null }), B);
});

test("a non-member falls back to the stored company, so the insert check still refuses a mismatch", () => {
  assert.equal(pickUserOwnerCompany({ sessionCompanyId: B, memberOfSession: false, storedCompanyId: A }), A);
  assert.equal(pickUserOwnerCompany({ sessionCompanyId: B, memberOfSession: false, storedCompanyId: null }), null);
});

test("with no session company (background jobs) the stored company is used, as before", () => {
  assert.equal(pickUserOwnerCompany({ memberOfSession: false, storedCompanyId: A }), A);
  assert.equal(pickUserOwnerCompany({ sessionCompanyId: null, memberOfSession: true, storedCompanyId: A }), A);
});

test("a malformed session company is never returned", () => {
  assert.equal(pickUserOwnerCompany({ sessionCompanyId: "not-a-uuid", memberOfSession: true, storedCompanyId: A }), A);
});

test("the owner lookup checks membership of the session company only", () => {
  const src = read("server/infrastructure/database/user-owner-company.ts");
  assert.match(src, /if \(isCompanyId\(sessionCompanyId\)\) \{/);
  assert.match(src, /eq\(userCompanyMemberships\.companyId, sessionCompanyId\), inArray\(userCompanyMemberships\.userId, ids\)/);
  assert.match(src, /pickUserOwnerCompany\(\{ sessionCompanyId, memberOfSession: members\.has\(r\.id\), storedCompanyId: r\.companyId \}\)/);
});

test("storage inserts owned by a user use the owner lookup with the session company", () => {
  const src = read("server/storage.ts");
  for (const [fn, line] of [
    ["createCampaign", "lookupUserOwnerCompany(db, insertCampaign.userId, companyId)"],
    ["createCall", "lookupUserOwnerCompany(db, insertCall.userId, companyId)"],
    ["createWebhook", "lookupUserOwnerCompany(db, webhook.userId, companyId)"],
  ]) {
    const start = src.indexOf(`async ${fn}(`);
    const body = src.slice(start, src.indexOf("\n  async ", start + 10));
    assert.ok(body.includes(line), `${fn} uses the owner lookup`);
    assert.doesNotMatch(body, /select\(\{ companyId: users\.companyId \}\)/, `${fn} no longer reads users.company_id directly`);
    // The fail-closed check is unchanged: session and owners must agree.
    assert.match(body, /resolveInsertCompanyId\(/);
  }
});

test("batch call inserts pass the session company to the owner lookup", () => {
  const src = read("server/utils/batch-utils.ts");
  assert.match(src, /const owners = await lookupUserOwnerCompanies\(db, uIds, sessionCompanyId\);/);
  assert.match(src, /inserts\.map\(c => c\.userId\),\n\s*options\.companyId\n\s*\);/);
});

test("new widgets take the session company when the owner is a member", () => {
  assert.match(read("server/modules/widget/widget-routes.ts"), /widgetService\.createWidget\(userId, widgetData, \(req as WidgetAuthRequest\)\.user\.companyId\)/);
  assert.match(read("server/modules/widget/widget-service.ts"), /lookupUserOwnerCompany\(db, userId, sessionCompanyId\)/);
});

test("human agents count for a company through membership too", () => {
  const src = read("server/modules/chatbot/wiring/has-human-agents.ts");
  assert.match(src, /leftJoin\(\s*schema\.userCompanyMemberships,/);
  assert.match(src, /or\(eq\(schema\.users\.companyId, companyId\), eq\(schema\.userCompanyMemberships\.companyId, companyId\)\)/);
});
