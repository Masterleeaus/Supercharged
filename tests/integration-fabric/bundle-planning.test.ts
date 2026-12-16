import { test } from "node:test";
import assert from "node:assert/strict";
import { planBundle, planSubstitution } from "../../server/integration-fabric/bundle-planning.ts";
const req=(id:string,version="1")=>({id,version});
const node=(id:string,dependencies:ReturnType<typeof req>[]=[],state="verified")=>({...req(id),owner:"owner",state,dependencies});
const contract=()=>({capabilityId:"finance.margin",scope:"tenant-a",contractDigest:"a".repeat(64),permissions:["finance.read","job.read"],effect:"read-only"});
test("bundle resolves shared dependency once before package roots",()=>{
  const result=planBundle({roots:[req("b"),req("a")],snapshot:[node("b",[req("common")]),node("a",[req("common")]),node("common")]});
  assert.deepEqual(result,{status:"candidate",diagnostics:["owner-review-required"],order:["common","a","b"],activationAllowed:false});
});
test("bundle blocks missing, cyclic, unverified and wrong-version requirements",()=>{
  for(const [snapshot,code] of [[[],"missing"],[[node("a",[req("a")])],"cycle"],[[node("a",[],"implemented")],"unverified"],[[{...node("a"),version:"2"}],"version"]] as const){
    const result=planBundle({roots:[req("a")],snapshot});assert.equal(result.status,"blocked");assert.ok(result.diagnostics.includes(code));assert.deepEqual(result.order,[]);
  }
  assert.equal(planBundle({roots:[],snapshot:[]}).status,"blocked");
});
test("diagnostics do not echo caller version strings",()=>{
  const result=planBundle({roots:[req("a","secret-version")],snapshot:[node("a")]});assert.deepEqual(result.diagnostics,["version"]);assert.equal(JSON.stringify(result).includes("secret-version"),false);
});
test("substitution is only a candidate even for identical metadata",()=>{
  const result=planSubstitution({reference:contract(),candidate:{...contract(),permissions:["job.read","finance.read"]}});
  assert.deepEqual(result,{status:"candidate",diagnostics:["shadow-evidence-required","owner-review-required"],order:[],activationAllowed:false});
});
test("substitution rejects scope, contract, capability, permission and effect changes",()=>{
  for(const candidate of [{...contract(),scope:"tenant-b"},{...contract(),contractDigest:"b".repeat(64)},{...contract(),capabilityId:"finance.quote"},{...contract(),permissions:["finance.read"]},{...contract(),permissions:["finance.read","job.read","finance.write"]},{...contract(),effect:"write"}]) assert.equal(planSubstitution({reference:contract(),candidate}).status,"blocked");
});
test("rejects proxy and accessor inputs without invoking caller",()=>{
  let calls=0;const hostile=new Proxy({}, {get(){calls++;throw Error("trap");}});
  assert.equal(planBundle(hostile).status,"blocked");assert.equal(planSubstitution(hostile).status,"blocked");
  const c=contract();Object.defineProperty(c,"scope",{enumerable:true,get(){calls++;return "tenant-a";}});
  assert.equal(planSubstitution({reference:contract(),candidate:c}).status,"blocked");assert.equal(calls,0);
});
