import { test } from "node:test";
import assert from "node:assert/strict";
import { validatePreparationPassport, verifyPreparationSource } from "../../server/integration-fabric/preparation-passport.ts";
const candidate = () => ({schemaVersion:1,capabilityId:"finance.margin",source:{locator:"fixture.zip",version:"1.0",sha256:"a".repeat(64)},license:{identifier:"MIT",evidence:"fixture LICENSE"},dependencies:[],permissions:["finance.read"],pathway:"php"});
test("valid evidence is never activation authority",()=>assert.deepEqual(validatePreparationPassport(candidate()),{valid:true,errors:[],activationAllowed:false}));
test("rejects unknown keys and invalid version",()=>{assert.equal(validatePreparationPassport({...candidate(),execute:true}).valid,false);assert.equal(validatePreparationPassport({...candidate(),schemaVersion:2}).valid,false);});
test("rejects missing provenance and unknown licence",()=>{const c=candidate();c.source.sha256="bad";c.license.identifier="NOASSERTION";assert.deepEqual(validatePreparationPassport(c).errors,["source.provenance","license.evidence"]);});
test("rejects duplicate dependencies and permissions",()=>{const d={name:"x",version:"1",evidence:"lock"};assert.deepEqual(validatePreparationPassport({...candidate(),dependencies:[d,d],permissions:["finance.read","finance.read"]}).errors,["dependency.duplicate","permissions.shape"]);});
test("rejects malformed inputs and pathways",()=>{for(const x of [null,[],{}, {...candidate(),pathway:"shell"},{...candidate(),dependencies:[null]}]) assert.equal(validatePreparationPassport(x).valid,false);});

test("rejects sparse permission arrays",()=>assert.equal(validatePreparationPassport({...candidate(),permissions:new Array(1)}).valid,false));
test("verifies known SHA256 bytes without granting activation",()=>{
  const c=candidate(); c.source.sha256="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  assert.deepEqual(verifyPreparationSource(c,Buffer.from("abc")),{valid:true,errors:[],activationAllowed:false});
  assert.deepEqual(verifyPreparationSource(c,Buffer.from("abd")),{valid:false,errors:["source.digestMismatch"],activationAllowed:false});
  assert.deepEqual(verifyPreparationSource(c,"abc"),{valid:false,errors:["source.bytes"],activationAllowed:false});
  assert.equal(verifyPreparationSource(null,Buffer.from("abc")).valid,false);
});
