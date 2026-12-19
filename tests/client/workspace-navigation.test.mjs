import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { WORKSPACE_FEATURES, workspaceRole, workspaceFeatures, workspaceFeatureActive } from "../../client/src/lib/workspace-navigation.ts";

const ids = (role, offline = false) => workspaceFeatures(role, offline).map(feature => feature.id);
test("registry: owner and administrator share the complete core navigation", () => {
  const expected = ["home", "customers", "bookings", "quotes", "jobs", "invoices", "services", "my-visits", "intelligence", "smart-tasks", "team", "workforce"];
  assert.deepEqual(ids("owner"), expected);
  assert.deepEqual(ids("admin"), expected);
});
test("registry: members retain only mounted business membership features", () => {
  assert.deepEqual(ids("member"), ["home", "customers", "my-visits", "intelligence"]);
  assert.deepEqual(ids("member", true), ["home", "customers", "my-visits", "offline-visits", "intelligence"]);
});
test("registry: unknown or stale role exposes no company-specific feature", () => {
  for (const role of [null, undefined, "super_admin", "OWNER", {}, 1]) {
    assert.equal(workspaceRole(role), null);
    assert.deepEqual(ids(role, true), ["home"]);
  }
});
test("registry: offline feature is opt-in and never exposes other manager tools", () => {
  assert.equal(ids("owner", true).filter(id => id === "offline-visits").length, 1);
  assert.ok(!ids("owner").includes("offline-visits"));
  assert.ok(!ids("member", true).includes("smart-tasks"));
});
test("registry: feature ids and destinations are unique", () => {
  assert.equal(new Set(WORKSPACE_FEATURES.map(feature => feature.id)).size, WORKSPACE_FEATURES.length);
  assert.equal(new Set(WORKSPACE_FEATURES.map(feature => feature.href)).size, WORKSPACE_FEATURES.length);
});
test("registry: only the selected settings tab is active", () => {
  const smart = "/app/settings?tab=smart-tasks", team = "/app/settings?tab=team";
  assert.equal(workspaceFeatureActive(smart, "/app/settings", "tab=smart-tasks"), true);
  assert.equal(workspaceFeatureActive(team, "/app/settings", "?tab=smart-tasks"), false);
  assert.equal(workspaceFeatureActive(team, "/app/settings", "?tab=team&from=home"), true);
  assert.equal(workspaceFeatureActive(smart, "/app/settings", ""), false);
});
test("registry: home alias and workforce subpages have correct active states", () => {
  assert.equal(workspaceFeatureActive("/app", "/app/dashboard", ""), true);
  assert.equal(workspaceFeatureActive("/app", "/app/jobs", ""), false);
  assert.equal(workspaceFeatureActive("/app/workforce/roster", "/app/workforce/tasks", ""), true);
  assert.equal(workspaceFeatureActive("/app/workforce/roster", "/app/agents", ""), false);
});
test("registry: owner and administrator home shortcuts link the mounted core business pages", () => {
  for (const role of ["owner", "admin"]) {
    const hrefs = workspaceFeatures(role, false).filter(feature => feature.shortcut).map(feature => feature.href);
    for (const href of ["/app/customers", "/app/services", "/app/quotes", "/app/jobs", "/app/bookings", "/app/invoices"]) {
      assert.ok(hrefs.includes(href), role + " home shortcut missing " + href);
    }
  }
});
test("registry: dashboard shortcuts are a subset of visible sidebar features", () => {
  for (const role of ["owner", "admin", "member", null]) {
    const visible = workspaceFeatures(role, false);
    const shortcuts = visible.filter(feature => feature.shortcut).map(feature => feature.id);
    assert.ok(shortcuts.every(id => visible.some(feature => feature.id === id)));
    if (role === "member") assert.deepEqual(shortcuts, ["customers", "my-visits", "intelligence"]);
  }
});
test("mounted source: registry destinations resolve in native router and settings", () => {
  const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
  const router = app.slice(app.indexOf("function UserRouter()"), app.indexOf("function TeamMemberRouter()"));
  assert.ok(router.length > 0);
  const settings = readFileSync(new URL("../../client/src/pages/Settings.tsx", import.meta.url), "utf8");
  for (const feature of WORKSPACE_FEATURES) {
    const [path, query] = feature.href.split("?");
    assert.ok(router.includes('path="' + path + '"'), feature.id + " route must exist");
    if (query) assert.ok(settings.includes('value="' + new URLSearchParams(query).get("tab") + '"'), feature.id + " tab must exist");
  }
  const sidebar = readFileSync(new URL("../../client/src/components/app-sidebar.tsx", import.meta.url), "utf8");
  const dashboard = readFileSync(new URL("../../client/src/pages/Dashboard.tsx", import.meta.url), "utf8");
  assert.match(sidebar, /workspace\.features\.map/);
  assert.match(dashboard, /workspace\.features\.filter/);
  assert.match(settings, /useEffect\(\(\) => setRequestedTab\(settingsTabFromSearch\(search\)\), \[search\]\)/);
});
