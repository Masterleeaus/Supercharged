// #196: run the committed-transition contract against the mounted business routes in a child process
// with the repo's TS loader, on disposable PostgreSQL only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {enabled} from './support/tenancy-migration-chain.mjs';

test('committed transitions: typed kinds from committed rows, no-op and rollback silence, partial vs full payment, tenant denial',{skip:!enabled,timeout:90000},async()=>{
 const scenario=fileURLToPath(new URL('./support/committed-transition-scenario.mjs',import.meta.url));
 try{
  const result=await promisify(execFile)(process.execPath,['--import','tsx',scenario],{timeout:80000,maxBuffer:1024*1024});
  assert.match(result.stdout,/COMMITTED_TRANSITION_ACCEPTANCE_OK/);
 }catch(error){
  assert.fail('Disposable committed-transition scenario failed: '+(error.stderr||error.stdout||error.message));
 }
});
