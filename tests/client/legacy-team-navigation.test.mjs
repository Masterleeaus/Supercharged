import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read = path => readFileSync(new URL("../../client/src/" + path, import.meta.url), "utf8");
test("every fixed legacy sidebar destination is mounted in the legacy router",()=>{
  const sidebar=read("components/TeamMemberSidebar.tsx");
  const router=read("App.tsx").split("function TeamMemberRouter()")[1].split("function AdminTeamMemberRouter()")[0];
  const routes=[...sidebar.matchAll(/url: "(\/app(?:\/[^"]*)?)"/g)].map(m=>m[1]);
  assert.ok(routes.length>15);
  for(const path of new Set(routes)) assert.ok(router.includes('path="'+path+'"'),path+" must resolve in the legacy router");
});
test("legacy grants are not silently remapped to general settings or native manager tools",()=>{
  const sidebar=read("components/TeamMemberSidebar.tsx");
  assert.doesNotMatch(sidebar,/url: "\/app\/(?:api-keys|team)"/);
  assert.doesNotMatch(sidebar,/url: "\/app\/settings\?tab=/);
  assert.match(sidebar,/if \(hasSectionAccess\(sectionId\)\)/);
  assert.match(sidebar,/hasPermission\('agents', 'flow_builder', 'canRead'\)/);
});
