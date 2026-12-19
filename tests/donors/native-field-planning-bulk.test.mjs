import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

// Original Field planner files are an isolated source intake, NOT mounted
// production routes. Preserve their local dependencies and run their original
// tests using a temporary compiled tree; only the test entrypoint path changes.
const root=fileURLToPath(new URL('../../server/integrations/field-link/vendor/native-planning/',import.meta.url));
const repo=fileURLToPath(new URL('../../',import.meta.url));
const manifests=['PROVENANCE-customer-care.json','PROVENANCE-scheduling-sales.json'];
const testNames=['customer-care','scheduling','sales'];

test('native Field bulk intake preserves original blob identities and complete local import closure',()=>{
 const files=manifests.flatMap(name=>JSON.parse(readFileSync(join(root,name),'utf8')).files);
 assert.equal(files.length,27);
 assert.equal(new Set(files.map(f=>f.destination)).size,27);
 for(const file of files){
  const bytes=readFileSync(join(repo,file.destination));
  const hash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(hash,file.blob,file.destination);
 }
});

test('native Field customer care, scheduling and sales original tests compile and run as a dependency batch',{timeout:120000},()=>{
 const tmp=mkdtempSync(join(tmpdir(),'tz-field-planners-'));
 try {
  writeFileSync(join(tmp,'package.json'),'{"type":"module"}\n');
  mkdirSync(join(tmp,'tests'));
  const require=createRequire(import.meta.url);
  const tsc=require.resolve('typescript/bin/tsc');
  const args=[tsc,'--target','ES2022','--module','NodeNext','--moduleResolution','NodeNext','--strict','--skipLibCheck','--rootDir',join(root,'src'),'--outDir',join(tmp,'.test-dist'),...testNames.map(name=>join(root,'src','workforce-native',name+'.ts'))];
  const compile=spawnSync(process.execPath,args,{encoding:'utf8',timeout:60000,maxBuffer:2*1024*1024});
  assert.equal(compile.status,0,compile.error?.message||compile.stdout+'\n'+compile.stderr);
  const paths=testNames.map(name=>{
   const file='workforce-native-'+name+'.test.mjs';
   const input=readFileSync(join(root,'upstream-tests',file),'utf8');
   const patched=input.replaceAll('../.test-dist/workforce-native/index.js','../.test-dist/workforce-native/'+name+'.js');
   const out=join(tmp,'tests',file);
   writeFileSync(out,patched);
   return out;
  });
  const run=spawnSync(process.execPath,['--test',...paths],{encoding:'utf8',timeout:60000,maxBuffer:2*1024*1024});
  assert.equal(run.status,0,run.error?.message||run.stdout+'\n'+run.stderr);
  assert.match(run.stdout,/# fail 0/);
  console.log(run.stdout.split('\n').filter(line=>/^# (tests|pass|fail|skipped) /.test(line)).join('\n'));
 }finally{rmSync(tmp,{recursive:true,force:true});}
});
