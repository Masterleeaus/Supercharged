// Use the repo's TS loader in an isolated process, matching business HTTP acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {enabled} from './support/tenancy-migration-chain.mjs';

test('first calendar HTTP setup is tenant-pinned, concurrent retry-safe and never overwrites existing settings',{skip:!enabled,timeout:90000},async()=>{
 const scenario=fileURLToPath(new URL('./support/onboarding-calendar-scenario.mjs',import.meta.url));
 try{
  const result=await promisify(execFile)(process.execPath,['--import','tsx',scenario],{timeout:80000,maxBuffer:1024*1024});
  assert.match(result.stdout,/ONBOARDING_CALENDAR_ACCEPTANCE_OK/);
 }catch(error){
  assert.fail('Disposable onboarding calendar HTTP scenario failed: '+(error.stderr||error.stdout||error.message));
 }
});
