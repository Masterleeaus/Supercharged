/**
 * Handler-group reads pinned to one company per call (#489). Groups 00 to 04 read tools get an executor bound to a
 * tenant transaction for the caller's company; writes keep the action journal path; a fixed executor still wins.
 * The disposable PostgreSQL test (tests/postgres/tenant-postgres-group-reads.test.mjs) runs it on the real role.
 * Run: node --test --experimental-transform-types tests/workforce/tenant-group-reads.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createReadToolDefinitions } from '../../server/workforce/tools/read-handlers.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const store = {
  async listBookings() { return []; }, async getBooking() { return null; },
  async listInvoices() { return []; }, async getInvoice() { return null; }, async listPayments() { return []; },
};
const ctx = (companyId) => ({ companyId, signal: new AbortController().signal });

function binding(rowsFor) {
  const runs = [];
  return {
    runs,
    async run(companyId, work) {
      const queries = [];
      runs.push({ companyId, queries, open: true });
      const entry = runs[runs.length - 1];
      try {
        return await work({
          async query(text, values) {
            if (!entry.open) throw new Error('closed');
            queries.push({ text, values });
            const rows = rowsFor(text, values, companyId);
            return { rows, rowCount: rows.length };
          },
        });
      } finally {
        entry.open = false;
      }
    },
  };
}

const byId = (defs) => Object.fromEntries(defs.map((d) => [d.id, d]));

test('a group read runs in its own tenant transaction for the caller company', async () => {
  const b = binding((text, values) => (/FROM work_orders/.test(text)
    ? [{ company_id: values[0], id: 'wo-1', client_id: null, property_id: null, title: 'Job', status: 'scheduled', total_cents: 0, completed_at: null }]
    : []));
  const defs = byId(createReadToolDefinitions(store, undefined, b));
  const out = await defs['work_orders.list'].handler({}, ctx(A));
  assert.equal(b.runs.length, 1);
  assert.equal(b.runs[0].companyId, A);
  assert.equal(b.runs[0].queries.length, 1);
  assert.equal(b.runs[0].queries[0].values[0], A);
  assert.deepEqual(out.rows.map((r) => r.id), ['wo-1']);

  await defs['work_orders.list'].handler({}, ctx(B));
  assert.equal(b.runs.length, 2);
  assert.equal(b.runs[1].companyId, B);
  assert.equal(b.runs[1].queries[0].values[0], B);
});

test('every group read is wrapped and no group write is', async () => {
  const b = binding(() => []);
  const wrapped = createReadToolDefinitions(store, undefined, b);
  const plain = createReadToolDefinitions(store);
  assert.deepEqual(wrapped.map((d) => [d.id, d.access]), plain.map((d) => [d.id, d.access]));
  const write = byId(wrapped)['staff_tasks.create'];
  assert.equal(write.access, 'write');
  // A write with no journal executor still refuses, and opens no tenant read transaction.
  await assert.rejects(write.handler({ title: 'Call back' }, ctx(A)));
  assert.equal(b.runs.length, 0);
});

test('a missing company id never opens a transaction', async () => {
  // withTenant itself also refuses a company id that is not a uuid, before it takes a connection.
  const b = binding(() => []);
  const defs = byId(createReadToolDefinitions(store, undefined, b));
  await assert.rejects(defs['work_orders.list'].handler({}, ctx('')), /companyId is required/);
  await assert.rejects(defs['work_orders.list'].handler({}, ctx(undefined)), /companyId is required/);
  assert.equal(b.runs.length, 0);
});

test('a fixed executor wins over the tenant binding; with neither, group reads refuse', async () => {
  const b = binding(() => []);
  const fixed = { calls: 0, async query() { this.calls += 1; return { rows: [], rowCount: 0 }; } };
  await byId(createReadToolDefinitions(store, fixed, b))['work_orders.list'].handler({}, ctx(A));
  assert.equal(fixed.calls, 1);
  assert.equal(b.runs.length, 0);
  await assert.rejects(byId(createReadToolDefinitions(store))['work_orders.list'].handler({}, ctx(A)), /no database executor/);
});
