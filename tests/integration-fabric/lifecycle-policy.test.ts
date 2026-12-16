import { test } from "node:test";
import assert from "node:assert/strict";
import { adviseLifecycleTransition } from "../../server/integration-fabric/lifecycle-policy.ts";
const hash = "a".repeat(64);
const advise = (from: unknown, to: unknown) => adviseLifecycleTransition(from,to,"tenant-a","tenant-a",hash,hash,"receipt-1");
test("sequential preparation is a candidate, not approval",()=>{
  assert.deepEqual(advise("DISCOVERED","PREPARED"),{disposition:"candidate",reason:"evidence.review-required",activationAllowed:false});
  assert.equal(advise("CONNECTED","VERIFIED").disposition,"candidate");
});
test("rejects skipping, repeated and unknown stages",()=>{
  for(const [from,to] of [["DISCOVERED","VERIFIED"],["PREPARED","PREPARED"],["x","PREPARED"]]) assert.equal(advise(from,to).disposition,"blocked");
});
test("delegates activation and recovery to existing owners",()=>{
  assert.deepEqual(advise("VERIFIED","ACTIVATED"),{disposition:"delegate",reason:"activation.owner-required",activationAllowed:false});
  assert.deepEqual(advise("VERIFIED","PREPARED"),{disposition:"delegate",reason:"recovery.owner-required",activationAllowed:false});
});
test("rejects mismatched scope, digest or missing evidence reference",()=>{
  assert.equal(adviseLifecycleTransition("PREPARED","IMPLEMENTED","tenant-a","tenant-b",hash,hash,"receipt-1").reason,"scope.mismatch");
  assert.equal(adviseLifecycleTransition("PREPARED","IMPLEMENTED","tenant-a","tenant-a",hash,"b".repeat(64),"receipt-1").reason,"evidence.binding");
  assert.equal(adviseLifecycleTransition("PREPARED","IMPLEMENTED","tenant-a","tenant-a",hash,hash,"").disposition,"blocked");
});
test("rejects object inputs without coercion or caller hooks",()=>{
  let calls=0;const hostile=new Proxy({}, {get(){calls++;throw Error("trap");}});
  assert.equal(adviseLifecycleTransition("PREPARED","IMPLEMENTED",hostile,"tenant-a",hash,hash,"receipt-1").disposition,"blocked");
  assert.equal(advise(hostile,"PREPARED").disposition,"blocked");assert.equal(calls,0);
});
