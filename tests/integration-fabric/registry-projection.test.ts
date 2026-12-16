import { test } from "node:test";
import assert from "node:assert/strict";
import { analyseDevelopmentRegistry } from "../../server/integration-fabric/registry-projection.ts";
const row=(id:string, dependencies:{id:string;version:string}[]=[])=>({id,version:"1",assigned_agent:"owner",lifecycle_state:"IMPLEMENTED",aliases:[],dependencies});
const registry=(...capabilities:unknown[])=>({schema_version:1,capabilities});
test("projects explicit non-authoritative metadata and finds transitive impact including cycles",()=>{
  const x=analyseDevelopmentRegistry(registry(row("a",[{id:"c",version:"1"}]),row("b",[{id:"a",version:"1"}]),row("c",[{id:"b",version:"1"}])),"a");
  assert.deepEqual(x.impacted,["b","c"]);assert.equal(x.impactComplete,true);assert.equal(x.snapshot.length,3);assert.equal(x.activationAllowed,false);
});
test("missing metadata never becomes implicit version, dependency or verification",()=>{
  const x=analyseDevelopmentRegistry(registry({id:"a",aliases:[],status:"MERGED",donor_implementations:[{version:"1"}]}),"a");
  assert.deepEqual(x.snapshot,[]);assert.equal(x.impactComplete,false);assert.deepEqual(x.blockers,["dependencies:a","lifecycle:a","owner:a","version:a"]);
});
test("does not promote claimed verified state without canonical verification mapping",()=>{
  const x=analyseDevelopmentRegistry(registry({...row("a"),lifecycle_state:"VERIFIED"}),"a");
  assert.deepEqual(x.snapshot,[]);assert.ok(x.blockers.includes("verification.mapping-required:a"));
});
test("normalizes aliases, detects duplicates and missing dependency targets",()=>{
  const x=analyseDevelopmentRegistry(registry({...row("a"),aliases:["Cost  Policy"]},{...row("b",[{id:"missing",version:"1"}]),aliases:["cost policy"]},row("a")),"a");
  assert.deepEqual(x.collisions,[{alias:"cost policy",ids:["a","b"]}]);assert.equal(x.impactComplete,false);assert.ok(x.blockers.includes("duplicate:a"));assert.ok(x.blockers.includes("dependency.missing:missing"));assert.deepEqual(x.snapshot.map(r=>r.id),["b"]);
});
test("unknown target and malformed proxy fail closed without invoking caller",()=>{
  let calls=0;const hostile=new Proxy(registry(row("a")),{get(){calls++;throw Error("trap");}});
  assert.deepEqual(analyseDevelopmentRegistry(hostile,"a").blockers,["registry.shape"]);assert.equal(calls,0);
  assert.equal(analyseDevelopmentRegistry(registry(row("a")),"missing").impactComplete,false);
});
