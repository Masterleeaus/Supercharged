import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { intelligencePath, intelligenceNavigation } from "../../client/src/lib/intelligence-navigation.ts";
const read = path => readFileSync(new URL("../../client/src/" + path, import.meta.url), "utf8");
test("native managers can discover all three product levels", () => {
  for (const role of ["owner", "admin"]) {
    assert.deepEqual(intelligenceNavigation(role).map(x => x.id), ["tasks", "assistant", "teams"]);
    assert.deepEqual(intelligenceNavigation(role).map(x => x.level), ["Free", "Tier 1", "Tier 2"]);
  }
});
test("native members only see Assistant; unknown roles see nothing", () => {
  assert.deepEqual(intelligenceNavigation("member").map(x => x.id), ["assistant"]);
  for (const role of [null, undefined, "", "manager", "super_admin", "OWNER", {}]) assert.deepEqual(intelligenceNavigation(role), []);
});
test("links point to the existing native routes and Smart Tasks tab", () => {
  const router = read("App.tsx").split("function UserRouter()")[1].split("function TeamMemberRouter()")[0];
  for (const surface of intelligenceNavigation("owner")) assert.ok(router.includes('path="' + surface.href.split("?")[0] + '"'));
  assert.match(read("pages/Settings.tsx"), /value="smart-tasks"/);
  const legacy = read("App.tsx").split("function TeamMemberRouter()")[1];
  assert.ok(!legacy.includes('path="' + intelligencePath + '"'));
});
test("workspace reuses the existing composer and explicit user request path", () => {
  const source = read("components/business/AssistantReadPanel.tsx");
  assert.match(source, /<AssistantReadPanel workspace\s*\/>/);
  assert.match(source, /<IntelligenceNavigation role=/);
  assert.match(source, /const composer = <ReadComposer/);
  assert.match(source, /TeamAuth\.isAuthenticated\(\)/);
  assert.match(source, /apiRequest\("POST", assistantReadPath, assistantQuestion\(question,prior,conversationHistory\(turns\)\), \{ expectedCompanyId: companyId, expectedActorId: actorId \}\)/);
});
test("existing Smart Tasks and Agent Teams link back without adding writes", () => {
  assert.match(read("components/settings/SmartTaskSettings.tsx"), /<IntelligenceHomeLink\s*\/>/);
  assert.match(read("pages/workforce/Roster.tsx"), /<IntelligenceHomeLink\s*\/>/);
  const nav = read("components/business/IntelligenceNavigation.tsx");
  assert.doesNotMatch(nav, /apiRequest|useMutation|fetch\(/);
  assert.match(nav, /not your active subscription/);
});
