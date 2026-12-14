import test from "node:test";
import assert from "node:assert/strict";
import { findMissingJobInvoice } from "../../server/modules/business/job-invoice-exception.mjs";

const company = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const job = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const completedAt = new Date("2026-12-14T00:00:00Z");
const row = { id: job, companyId: company, completedAt };
function client(rows) {
  const calls = [];
  return { calls, async query(sql, args) { calls.push({ sql, args }); return { rows }; } };
}

test("exception uses canonical job and invoice tables, tenant context and database grace clock", async () => {
  const db = client([row]);
  const result = await findMissingJobInvoice(db, company, job, 60);
  const { sql, args } = db.calls[0];
  assert.deepEqual(args, [company, job, 60]);
  assert.match(sql, /^SELECT/);
  assert.match(sql, /FROM public\.work_orders j/);
  assert.match(sql, /j\.company_id = \$1 AND j\.id = \$2/);
  assert.match(sql, /current_setting\('app\.company_id', true\)/);
  assert.match(sql, /j\.status = 'completed'/);
  assert.match(sql, /j\.completed_at <= now\(\) - \(\$3::integer \* interval '1 minute'\)/);
  assert.match(sql, /NOT EXISTS \(SELECT 1 FROM public\.service_invoices i/);
  assert.match(sql, /i\.company_id = j\.company_id AND i\.work_order_id = j\.id/);
  assert.deepEqual(result, { companyId: company, jobId: job, completedAt: completedAt.toISOString(), reason: "completed_job_missing_invoice", effectKey: `job.missing_invoice:${company}:${job}` });
  assert.ok(Object.isFrozen(result));
  assert.equal(db.calls.length, 1);
});

test("empty scoped result is a no-op; stable effect identity does not depend on grace or casing", async () => {
  assert.equal(await findMissingJobInvoice(client([]), company, job, 60), null);
  const a = await findMissingJobInvoice(client([row]), company, job, 1);
  const b = await findMissingJobInvoice(client([row]), company, job.toUpperCase(), 120);
  assert.equal(a.effectKey, b.effectKey);
});

test("invalid identifiers and grace are refused before querying", async () => {
  const db = client([]);
  for (const grace of [0, -1, 1.5, NaN, Infinity, 43201, "60"]) {
    await assert.rejects(findMissingJobInvoice(db, company, job, grace), /Invalid invoice exception request/);
  }
  await assert.rejects(findMissingJobInvoice(db, "other", job, 60));
  await assert.rejects(findMissingJobInvoice(db, company, "other", 60));
  assert.equal(db.calls.length, 0);
});

test("foreign, malformed or duplicate query projections fail closed", async () => {
  for (const rows of [[{ ...row, companyId: other }], [{ ...row, id: other }], [{ ...row, completedAt: null }], [{ ...row, completedAt: new Date(NaN) }], [row, row]]) {
    await assert.rejects(findMissingJobInvoice(client(rows), company, job, 60), /Invalid invoice exception projection/);
  }
});
