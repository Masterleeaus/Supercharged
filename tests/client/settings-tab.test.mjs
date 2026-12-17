import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { settingsTabFromSearch, settingsTabUrl } from "../../client/src/lib/settings-tab.ts";

const path = "https://workspace.example/app/settings";
test("a Smart Tasks selection survives a fresh Settings load", () => {
  const selected = new URL(settingsTabUrl(path, "smart-tasks"));
  assert.equal(settingsTabFromSearch(selected.search), "smart-tasks");
  assert.equal(settingsTabFromSearch(""), "profile");
});
test("switching tabs replaces the tab parameter without dropping query or hash", () => {
  const selected = new URL(settingsTabUrl(path + "?from=jobs&tab=smart-tasks#content", "profile"));
  assert.equal(selected.pathname, "/app/settings");
  assert.deepEqual(selected.searchParams.getAll("tab"), ["profile"]);
  assert.equal(selected.searchParams.get("from"), "jobs");
  assert.equal(selected.hash, "#content");
});
test("the Settings tab control replaces the current history entry and keeps its state", () => {
  const source = readFileSync(new URL("../../client/src/pages/Settings.tsx", import.meta.url), "utf8");
  assert.match(source, /useState\(\(\) => settingsTabFromSearch\(window\.location\.search\)\)/);
  assert.match(source, /<Tabs value=\{activeTab\} onValueChange=\{selectSettingsTab\}/);
  assert.match(source, /history\.replaceState\(window\.history\.state, "", settingsTabUrl\(window\.location\.href, tab\)\)/);
});
