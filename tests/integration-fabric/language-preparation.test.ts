import { test } from "node:test";
import assert from "node:assert/strict";
import { prepareLanguages } from "../../server/integration-fabric/language-preparation.ts";
const inventory=(...paths:string[])=>({schemaVersion:1,files:paths.map(path=>({path,sha256:"a".repeat(64)}))});
test("native TypeScript manifest, sources, tests and lock inventory",()=>{
  const x=prepareLanguages(inventory("package.json","package-lock.json","src/main.ts","tests/main.test.ts","node_modules/a/index.ts"));
  assert.equal(x.status,"candidate");assert.equal(x.activationAllowed,false);
  assert.deepEqual(x.candidates[0].sources,["src/main.ts"]);assert.deepEqual(x.candidates[0].tests,["tests/main.test.ts"]);
  assert.deepEqual(x.candidates[0].locks,["package-lock.json"]);
});
test("PHP framework candidates distinguish Laravel and WordPress without claiming proof",()=>{
  assert.equal(prepareLanguages(inventory("composer.json","artisan","bootstrap/app.php","app/Engine.php")).candidates[0].framework,"laravel-candidate");
  assert.equal(prepareLanguages(inventory("wp-includes/version.php","wp-content/plugins/foo/main.php")).candidates[0].framework,"wordpress-candidate");
  assert.equal(prepareLanguages(inventory("composer.json","src/Engine.php")).candidates[0].framework,"none");
});
test("mixed Python and Rust inventory yields separate candidates",()=>{
  const x=prepareLanguages(inventory("pyproject.toml","main.py","tests/test_main.py","Cargo.toml","Cargo.lock","src/lib.rs"));
  assert.deepEqual(x.candidates.map(c=>c.language),["python","rust"]);assert.ok(x.candidates[0].review.includes("lockfile-not-observed"));assert.ok(x.candidates[1].review.includes("tests-not-observed"));
});
test("rejects unsafe paths, case collisions, bad digest and ambiguous frameworks",()=>{
  for(const p of ["../x.ts","/x.ts","C:/x.ts","src\\x.ts","src/./x.ts","src//x.ts"]) assert.equal(prepareLanguages(inventory(p)).status,"blocked");
  assert.equal(prepareLanguages(inventory("src/a.ts","src/A.ts")).errors[0],"inventory.duplicate");
  assert.equal(prepareLanguages({schemaVersion:1,files:[{path:"a.ts",sha256:"bad"}]}).status,"blocked");
  assert.equal(prepareLanguages(inventory("artisan","bootstrap/app.php","wp-includes/version.php")).errors[0],"inventory.framework-ambiguous");
});
test("rejects unsupported, malformed and hostile inputs without invoking caller",()=>{
  assert.equal(prepareLanguages(inventory("src/main.ts")).errors[0],"inventory.unsupported");
  let calls=0;const hostile=new Proxy(inventory("package.json","src/a.ts"),{get(){calls++;throw Error("trap");}});
  assert.equal(prepareLanguages(hostile).status,"blocked");assert.equal(calls,0);
  assert.equal(prepareLanguages({...inventory("package.json","src/a.ts"),execute:true}).status,"blocked");
});
test("host extension manifest admits PHP inventory without claiming framework or runtime verification",()=>{
  const x=prepareLanguages(inventory("extension.json","src/Engine.php","tests/EngineTest.php"));
  assert.equal(x.status,"candidate");assert.equal(x.activationAllowed,false);
  assert.equal(x.candidates[0].language,"php");assert.equal(x.candidates[0].framework,"none");
  assert.deepEqual(x.candidates[0].manifests,["extension.json"]);
  assert.deepEqual(x.candidates[0].tests,["tests/EngineTest.php"]);
  assert.ok(x.candidates[0].review.includes("confirm-extension-manifest"));
  assert.ok(x.candidates[0].review.includes("review-host-framework-dependencies"));
  assert.ok(x.candidates[0].review.includes("lockfile-not-observed"));
  assert.equal(prepareLanguages(inventory("extension.json","README.md")).status,"blocked");
});
