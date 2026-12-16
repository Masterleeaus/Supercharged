import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {enabled} from './support/tenancy-migration-chain.mjs';
test('mounted assigned visits: current member, assignment and tenant scope',{skip:!enabled,timeout:90000},async()=>{
 const scenario=fileURLToPath(new URL('./support/assigned-visits-scenario.mjs',import.meta.url));
 const result=await promisify(execFile)(process.execPath,['--import','tsx',scenario],{timeout:80000,maxBuffer:1024*1024});
 assert.match(result.stdout,/ASSIGNED_VISITS_ACCEPTANCE_OK/);
});
