// Run the production route modules through the repository's tsx loader (including @shared aliases).
// No database or server imports occur in the ordinary unit suite when disposable PG is disabled.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { enabled } from './support/tenancy-migration-chain.mjs';

test('mounted customer HTTP: real JWT, two tenants, membership, CRUD and durable receipts', { skip: !enabled, timeout: 90000 }, async () => {
  const scenario = fileURLToPath(new URL('./support/customer-http-scenario.mjs', import.meta.url));
  try {
    const result = await promisify(execFile)(process.execPath, ['--import', 'tsx', scenario], {
      timeout: 80000, maxBuffer: 1024 * 1024,
    });
    assert.match(result.stdout, /CUSTOMER_HTTP_ACCEPTANCE_OK/);
  } catch (error) {
    assert.fail('Disposable customer HTTP scenario failed: ' + (error.stderr || error.stdout || error.message));
  }
});
