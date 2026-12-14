// Use the repo's TS loader to execute production route modules, not mocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {enabled} from './support/tenancy-migration-chain.mjs';

test('mounted business HTTP: real JWT, tenant isolation, quote to paid invoice and atomic receipts',{skip:!enabled,timeout:90000},async()=>{
 const scenario=fileURLToPath(new URL('./support/business-http-scenario.mjs',import.meta.url));
 try{
  const result=await promisify(execFile)(process.execPath,['--import','tsx',scenario],{timeout:80000,maxBuffer:1024*1024});
  assert.match(result.stdout,/BUSINESS_HTTP_ACCEPTANCE_OK/);
 }catch(error){
  assert.fail('Disposable business HTTP scenario failed: '+(error.stderr||error.stdout||error.message));
 }
});
