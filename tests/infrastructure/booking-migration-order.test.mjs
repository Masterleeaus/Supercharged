import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
test('booking migrations extend the deployed business journal without moving its last entry', () => {
  const { entries } = JSON.parse(read('migrations/meta/_journal.json'));
  const expected = [
    [45, '0044a_audit_company_scope', 1796400001000],
    [46, '0046_business_services', 1796500000000],
    [47, '0047_quote_job_foundation', 1796600000000],
    [48, '0048_service_invoices', 1796700000000],
    [49, '0049_job_visits', 1796800000000],
    [50, '0050_business_api_authority', 1796900000000],
    [51, '0051_quote_price_snapshots', 1797000000000],
    [52, '0052_chatbot_booking_tables', 1797050000000],
    [53, '0053_chatbot_booking_service_link', 1797100000000],
  ];
  assert.deepEqual(entries.slice(45, 54).map(x => [x.idx, x.tag, x.when]), expected);
  const runner = read('scripts/run-safe-migration.mjs');
  const paths = expected.map(([, tag]) => runner.indexOf("'" + tag + ".sql'"));
  assert.ok(paths.every((p, i) => p >= 0 && (i === 0 || p > paths[i - 1])));
});
