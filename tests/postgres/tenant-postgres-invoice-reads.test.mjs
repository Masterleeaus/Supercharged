// Use the repo's TS loader to execute production route modules, not mocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {enabled} from './support/tenancy-migration-chain.mjs';

test('mounted invoice reads: pagination beyond 100, exact lookup and tenant denial',{skip:!enabled,timeout:90000},async()=>{
 const scenario=fileURLToPath(new URL('./support/invoice-read-scenario.mjs',import.meta.url));
 try{
  const result=await promisify(execFile)(process.execPath,['--import','tsx',scenario],{timeout:80000,maxBuffer:1024*1024});
  assert.match(result.stdout,/INVOICE_READ_ACCEPTANCE_OK/);
 }catch(error){
  assert.fail('Disposable invoice read scenario failed: '+(error.stderr||error.stdout||error.message));
 }
});
