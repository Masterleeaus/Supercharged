import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=new URL('../../server/workforce/settings/starter-planning-source/',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('SOURCE-MANIFEST.json',root),'utf8'));
test('all 54 pinned original starter planning files retain exact Git blob hashes',()=>{
 assert.equal(manifest.files.length,54);
 assert.equal(new Set(manifest.files.map(f=>f.targetPath)).size,54);
 for(const f of manifest.files){
  const url=new URL(f.targetPath,root),bytes=readFileSync(url);
  assert.equal(bytes.length,f.bytes,f.targetPath);
  const sha=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(sha,f.sha,f.targetPath);
  if(f.targetPath.endsWith('.json'))assert.doesNotThrow(()=>JSON.parse(bytes.toString('utf8')),f.targetPath);
  if(f.targetPath.endsWith('.mjs')){
   const r=spawnSync(process.execPath,['--check',fileURLToPath(url)],{encoding:'utf8'});
   assert.equal(r.status,0,f.targetPath+' '+r.stderr);
  }
 }
});
test('run original rebooking passes 02 through 11, preserving donor relative imports',()=>{
 assert.equal(manifest.originalSuitesSelected.length,10);
 assert.equal(manifest.historicalSuitesDeferred.length,3);
 const r=spawnSync(process.execPath,['--test',...manifest.originalSuitesSelected.map(p=>fileURLToPath(new URL(p,root)))],{encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024});
 assert.equal(r.status,0,(r.error?.message??'')+'\n'+r.stdout+'\n'+r.stderr);
});
