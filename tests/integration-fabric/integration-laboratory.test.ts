import { test } from "node:test";
import assert from "node:assert/strict";
import { compareParityEvidence } from "../../server/integration-fabric/integration-laboratory.ts";
import { adviseLifecycleTransition } from "../../server/integration-fabric/lifecycle-policy.ts";
const hash="a".repeat(64);
const fixture=(id:string,expected:unknown,reference:unknown,candidate:unknown)=>({id,inputDigest:hash,expected,reference,candidate});
const suite=(...fixtures:unknown[])=>({schemaVersion:1,referenceDigest:hash,candidateDigest:"b".repeat(64),fixtures});
test("stable comparison ignores record key order but preserves array order and types",()=>{
  const x=compareParityEvidence(suite(fixture("b",{x:1,y:[true,null]},{y:[true,null],x:1},{x:1,y:[true,null]}),fixture("a",[1,2],[1,2],[1,2])));
  assert.equal(x.status,"match");assert.deepEqual(x.cases.map(c=>c.id),["a","b"]);assert.equal(x.activationAllowed,false);
  assert.equal(compareParityEvidence(suite(fixture("a",[1,2],[1,2],[2,1]))).status,"mismatch");
  assert.equal(compareParityEvidence(suite(fixture("a",1,1,"1"))).status,"mismatch");
});
test("matching incorrect observations fail the independent oracle",()=>{
  const x=compareParityEvidence(suite(fixture("a",42,41,41)));
  assert.equal(x.status,"mismatch");assert.deepEqual(x.cases[0],{id:"a",inputDigest:hash,referenceMatches:false,candidateMatches:false,parity:true});
});
test("reports no raw fixture output",()=>{
  const x=compareParityEvidence(suite(fixture("a","secret-value","secret-value","wrong-value")));
  assert.equal(x.status,"mismatch");assert.equal(JSON.stringify(x).includes("secret-value"),false);assert.equal(JSON.stringify(x).includes("wrong-value"),false);
});
test("rejects empty, duplicate, incomplete, accessor and proxy evidence",()=>{
  assert.equal(compareParityEvidence(suite()).status,"invalid");
  assert.equal(compareParityEvidence(suite(fixture("a",1,1,1),fixture("a",1,1,1))).status,"invalid");
  assert.equal(compareParityEvidence(suite({id:"a",inputDigest:hash,expected:1,reference:1})).status,"invalid");
  let calls=0;const f=fixture("a",1,1,1);Object.defineProperty(f,"candidate",{enumerable:true,get(){calls++;return 1;}});
  assert.equal(compareParityEvidence(suite(f)).status,"invalid");
  assert.equal(compareParityEvidence(new Proxy(suite(f),{get(){calls++;throw Error("trap");}})).status,"invalid");assert.equal(calls,0);
});
test("real merged native lifecycle policy agrees with independently specified control outputs",()=>{
  const transitions=[["DISCOVERED","PREPARED","candidate","evidence.review-required"],["PREPARED","VERIFIED","blocked","stage.sequence"],["VERIFIED","ACTIVATED","delegate","activation.owner-required"],["VERIFIED","PREPARED","delegate","recovery.owner-required"]];
  const fixtures=transitions.map(([from,to,disposition,reason],i)=>{
    const expected={disposition,reason,activationAllowed:false};
    return fixture(String(i),expected,expected,adviseLifecycleTransition(from,to,"tenant","tenant",hash,hash,"receipt"));
  });
  assert.equal(compareParityEvidence(suite(...fixtures)).status,"match");
});
