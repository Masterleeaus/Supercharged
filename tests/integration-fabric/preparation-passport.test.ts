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

test("rejects custom iterators without invoking them",()=>{
  const c=candidate(); let invoked=false;
  Object.defineProperty(c.permissions,Symbol.iterator,{value:function*(){invoked=true;yield "finance.read";}});
  assert.equal(validatePreparationPassport(c).valid,false); assert.equal(invoked,false);
  const d=candidate(); Object.defineProperty(d.dependencies,Symbol.iterator,{value:function*(){invoked=true; yield* []; }});
  assert.equal(validatePreparationPassport(d).valid,false); assert.equal(invoked,false);
});
test("rejects changing digest accessor without invoking it",()=>{
  const c=candidate(); let calls=0;
  Object.defineProperty(c.source,"sha256",{enumerable:true,get(){calls++;return "a".repeat(64);}});
  assert.equal(verifyPreparationSource(c,Buffer.from("abc")).valid,false); assert.equal(calls,0);
});
test("rejects proxies, custom prototypes and extra array properties",()=>{
  const c=candidate(); let calls=0;
  assert.equal(validatePreparationPassport(new Proxy(c,{ownKeys(){calls++;return Reflect.ownKeys(c);}})).valid,false);
  assert.equal(calls,0);
  Object.setPrototypeOf(c.source,{});
  assert.equal(validatePreparationPassport(c).valid,false);
  const d=candidate(); Object.defineProperty(d.permissions,"extra",{value:1,enumerable:true});
  assert.equal(validatePreparationPassport(d).valid,false);
});

test("rejects invalid source byte inputs", () => {
  const transferred = new Uint8Array([1, 2]);
  structuredClone(transferred.buffer, { transfer: [transferred.buffer] });
  for (const input of [null, [1, 2], new Uint16Array([1, 2]), transferred]) {
    assert.deepEqual(verifyPreparationSource(candidate(), input), {
      valid: false, errors: ["source.bytes"], activationAllowed: false,
    });
  }
});

test("rejects shared backing without invoking caller buffer getters", () => {
  const c = candidate();
  c.source.sha256 = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  const shared = new Uint8Array(new SharedArrayBuffer(3));
  shared.set([97, 98, 99]);
  let calls = 0;
  Object.defineProperty(shared, "buffer", {get(){calls++;return new ArrayBuffer(3);}});
  assert.deepEqual(verifyPreparationSource(c, shared), {
    valid:false,errors:["source.bytes"],activationAllowed:false,
  });
  const ordinary = new Uint8Array([97, 98, 99]);
  Object.defineProperty(ordinary, "buffer", {get(){calls++;throw Error("caller getter");}});
  assert.deepEqual(verifyPreparationSource(c, ordinary), {
    valid:true,errors:[],activationAllowed:false,
  });
  assert.equal(calls,0);
});
