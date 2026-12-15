import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareIntegrationCandidate } from "../../server/integration-fabric/integration-factory.ts";
import type { CapabilitySnapshotEntry } from "../../server/integration-fabric/dependency-graph.ts";
const fixture = () => ({
  passport:{schemaVersion:1,capabilityId:"finance.margin",source:{locator:"fixture.zip",version:"1",sha256:"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"},license:{identifier:"MIT",evidence:"fixture LICENSE"},dependencies:[],permissions:["finance.read"],pathway:"native"},
  sourceBytes:Buffer.from("abc"),
  capabilityRequirements:[{id:"finance.cost",version:"1"}],
  canonicalSnapshot:[{id:"finance.cost",version:"1",owner:"finance",state:"verified",dependencies:[]}] as CapabilitySnapshotEntry[]
});
test("valid candidate carries dependency order but never activation",()=>{
  assert.deepEqual(prepareIntegrationCandidate(fixture()),{status:"candidate",errors:[],dependencyOrder:["finance.cost"],activationAllowed:false});
});
test("tampered bytes block preparation before graph evaluation",()=>{
  assert.deepEqual(prepareIntegrationCandidate({...fixture(),sourceBytes:Buffer.from("bad"),canonicalSnapshot:[]}),{status:"blocked",errors:["source.digestMismatch"],dependencyOrder:[],activationAllowed:false});
});
test("missing or unverified capability blocks preparation",()=>{
  const x=fixture();
  assert.deepEqual(prepareIntegrationCandidate({...x,canonicalSnapshot:[]}).errors,["missing:finance.cost"]);
  assert.deepEqual(prepareIntegrationCandidate({...x,canonicalSnapshot:[{...x.canonicalSnapshot[0],state:"declared"}]}).errors,["unverified:finance.cost"]);
});
test("invalid licence cannot be bypassed by valid dependency graph",()=>{
  const x=fixture(); x.passport.license.identifier="NOASSERTION";
  assert.deepEqual(prepareIntegrationCandidate(x),{status:"blocked",errors:["license.evidence"],dependencyOrder:[],activationAllowed:false});
});
