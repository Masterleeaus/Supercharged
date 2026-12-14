import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const source = fs.readFileSync(new URL("../../server/routes/core/client-routes.ts", import.meta.url), "utf8");

test("customer and property endpoints require authentication and verified company scope", () => {
  assert.match(source, /authenticateToken/);
  assert.match(source, /getCompanyScope\(req\)/);
  assert.match(source, /CompanyScopeError/);
  assert.doesNotMatch(source, /req\.(body|query|params)\??\.companyId/);
});

test("customer create derives companyId from the verified session", () => {
  assert.match(source, /tx\.insert\(clients\)\.values\(\{[\s\S]*?companyId,[\s\S]*?name: parsed\.data\.name/);
  assert.match(source, /clientInput = z\.object\(\{[\s\S]*?name:[\s\S]*?\}\)\.strict\(\)/);
  assert.doesNotMatch(source.slice(source.indexOf("const clientInput"), source.indexOf("const clientPatch")), /companyId/);
});

test("every customer lookup and mutation constrains the verified company", () => {
  const customerOperations = source.split("app.").filter((part) => /(?:get|post|patch|delete)\("\/api\/desk\/clients/.test(part));
  assert.equal(customerOperations.length, 9, "expected five customer operations and four property operations");
  for (const operation of customerOperations) {
    assert.match(operation, /companyIdFor\(req, res\)/, "each endpoint must fail closed without a company");
  }
  assert.match(source, /eq\(clients\.companyId, companyId\)/);
  assert.match(source, /eq\(properties\.companyId, companyId\)/);
});

test("property creation first verifies the parent customer in the same company", () => {
  const createProperty = source.slice(source.indexOf('app.post("/api/desk/clients/:clientId/properties"'));
  assert.ok(createProperty.indexOf("eq(clients.companyId, companyId)") < createProperty.indexOf("tx.insert(properties)"));
  assert.match(createProperty, /clientId: client\.id/);
  assert.match(createProperty, /companyId,/);
});

test("property updates and deletes are bound to property, parent customer and company", () => {
  const update = source.slice(source.indexOf('app.patch("/api/desk/clients/:clientId/properties/:propertyId"'), source.indexOf('app.delete("/api/desk/clients/:clientId/properties/:propertyId"'));
  const remove = source.slice(source.indexOf('app.delete("/api/desk/clients/:clientId/properties/:propertyId"'));
  for (const operation of [update, remove]) {
    assert.match(operation, /eq\(properties\.id, req\.params\.propertyId\)/);
    assert.match(operation, /eq\(properties\.clientId, req\.params\.clientId\)/);
    assert.match(operation, /eq\(properties\.companyId, companyId\)/);
  }
});


test("all customer routes use the restricted tenant transaction and no global database handle", () => {
  const operations = source.split("app.").filter((part) => /(?:get|post|patch|delete)\("\/api\/desk\/clients/.test(part));
  for (const operation of operations) {
    assert.match(operation, /withTenant\(pool, companyId, async \(connection\)/);
    assert.match(operation, /const tx = drizzle\(connection/);
    assert.doesNotMatch(operation, /\bdb\./);
    assert.match(operation, /\}\);\s*respond\(\);/);
  }
});
