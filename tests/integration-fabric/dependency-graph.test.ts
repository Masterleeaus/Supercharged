import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDependencies, type CapabilitySnapshotEntry } from "../../server/integration-fabric/dependency-graph.ts";
const req = (id:string,version="1") => ({id,version});
const node = (id:string, dependencies= [ ] as ReturnType<typeof req>[], state:CapabilitySnapshotEntry["state"]="verified"):CapabilitySnapshotEntry => ({...req(id),owner:"canonical-owner",state,dependencies});
test("orders dependencies first, independent of input order, without activation",()=>{
  const snapshot=[node("app",[req("z"),req("a")]),node("z",[req("a")]),node("a")];
  const expected={valid:true,order:["a","z","app"],errors:[],activationAllowed:false};
  assert.deepEqual(resolveDependencies([req("app")],snapshot),expected);
  assert.deepEqual(resolveDependencies([req("app")],[...snapshot].reverse()),expected);
});
test("missing and version mismatch fail closed",()=>{
  assert.deepEqual(resolveDependencies([req("a"),req("b","2")],[node("b")]),{valid:false,order:[],errors:["missing:a","version:b:2"],activationAllowed:false});
});
test("duplicate canonical owners fail even with same version",()=>{
  assert.deepEqual(resolveDependencies([req("a")],[node("a"),{...node("a"),owner:"other"}]).errors,["duplicate:a"]);
});
test("declaration and implementation alone cannot satisfy dependency",()=>{
  for(const state of ["declared","discovered","implemented"] as const) assert.deepEqual(resolveDependencies([req("a")],[node("a",[],state)]).errors,["unverified:a"]);
});
test("cycle fails without partial order",()=>{
  assert.deepEqual(resolveDependencies([req("a")],[node("a",[req("b")]),node("b",[req("a")])]),{valid:false,order:[],errors:["cycle:a"],activationAllowed:false});
});
test("self-cycle, sparse inputs and oversized graph rejected",()=>{
  assert.equal(resolveDependencies([req("a")],[node("a",[req("a")])]).valid,false);
  assert.equal(resolveDependencies(new Array(1),[]).valid,false);
  assert.equal(resolveDependencies([],new Array(1001)).valid,false);
});
test("checks each version even when another path already visited the node",()=>{
  assert.equal(resolveDependencies([req("a"),req("a","2")],[node("a")]).valid,false);
});

test("rejects custom root, snapshot and dependency iterators without invocation",()=>{
  let calls=0;
  const roots=[req("missing")];
  Object.defineProperty(roots,Symbol.iterator,{value:function*(){calls++; yield* []; }});
  assert.equal(resolveDependencies(roots,[]).valid,false);
  const snapshot=[node("a")];
  Object.defineProperty(snapshot,Symbol.iterator,{value:function*(){calls++; yield* []; }});
  assert.equal(resolveDependencies([req("a")],snapshot).valid,false);
  const deps=[req("missing")];
  Object.defineProperty(deps,Symbol.iterator,{value:function*(){calls++; yield* []; }});
  assert.equal(resolveDependencies([req("a")],[node("a",deps)]).valid,false);
  assert.equal(calls,0);
});
test("rejects nested accessor without invoking it",()=>{
  const root=req("a"); let calls=0;
  Object.defineProperty(root,"id",{enumerable:true,get(){calls++;return "a";}});
  assert.equal(resolveDependencies([root],[node("a")]).valid,false);
  assert.equal(calls,0);
});

test("rejects ordinary non-array graph inputs", () => {
  const invalid = JSON.parse('{"id":"app"}');
  for (const result of [resolveDependencies(invalid, []), resolveDependencies([], invalid)]) {
    assert.deepEqual(result, { valid: false, order: [], errors: ["graph.bounds"], activationAllowed: false });
  }
});
