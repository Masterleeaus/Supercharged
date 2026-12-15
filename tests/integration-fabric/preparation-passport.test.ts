import { test } from "node:test";
import assert from "node:assert/strict";
import { validatePreparationPassport } from "../../server/integration-fabric/preparation-passport.ts";
const candidate = () => ({schemaVersion:1,capabilityId:"finance.margin",source:{locator:"fixture.zip",version:"1.0",sha256:"a".repeat(64)},license:{identifier:"MIT",evidence:"fixture LICENSE"},dependencies:[],permissions:["finance.read"],pathway:"php"});
test("valid evidence is never activation authority",()=>assert.deepEqual(validatePreparationPassport(candidate()),{valid:true,errors:[],activationAllowed:false}));
test("rejects unknown keys and invalid version",()=>{assert.equal(validatePreparationPassport({...candidate(),execute:true}).valid,false);assert.equal(validatePreparationPassport({...candidate(),schemaVersion:2}).valid,false);});
test("rejects missing provenance and unknown licence",()=>{const c=candidate();c.source.sha256="bad";c.license.identifier="NOASSERTION";assert.deepEqual(validatePreparationPassport(c).errors,["source.provenance","license.evidence"]);});
test("rejects duplicate dependencies and permissions",()=>{const d={name:"x",version:"1",evidence:"lock"};assert.deepEqual(validatePreparationPassport({...candidate(),dependencies:[d,d],permissions:["finance.read","finance.read"]}).errors,["dependency.duplicate","permissions.shape"]);});
test("rejects malformed inputs and pathways",()=>{for(const x of [null,[],{}, {...candidate(),pathway:"shell"},{...candidate(),dependencies:[null]}]) assert.equal(validatePreparationPassport(x).valid,false);});
