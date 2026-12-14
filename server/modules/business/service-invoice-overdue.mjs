// Canonical service-invoice overdue read for Smart Tasks (#613).
// Caller must establish a live authorized withTenant transaction.
// No subscription invoices, customer contact data, state changes or payment writes.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CURRENCY = /^[A-Z]{3}$/;
function safeCount(value) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value)) throw Error('Invalid overdue aggregate');
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw Error('Overdue aggregate exceeds safe integer range');
  return parsed;
}

export async function inspectOverdueServiceInvoices(client, companyId) {
  if (typeof companyId !== 'string' || !UUID.test(companyId)) throw TypeError('Canonical company UUID required');
  // LEFT JOIN preserves the tenant pin even when there are no overdue records.
  // "Overdue" is based on due_at and unpaid balance, not a potentially stale status label.
  const result = await client.query(`WITH scope AS (
    SELECT nullif(current_setting('app.company_id',true),'')::uuid AS company_id
  )
  SELECT scope.company_id AS "companyId", totals.currency, totals.count, totals."outstandingCents"
    FROM scope LEFT JOIN LATERAL (
      SELECT i.currency, count(*)::text AS count,
             sum(i.total_cents::bigint-i.paid_cents::bigint)::text AS "outstandingCents"
        FROM public.service_invoices i
       WHERE i.company_id=$1 AND i.company_id=scope.company_id
         AND i.status IN ('sent','partial','overdue')
         AND i.due_at<now() AND i.paid_cents<i.total_cents
       GROUP BY i.currency ORDER BY i.currency LIMIT 257
    ) totals ON true ORDER BY totals.currency`, [companyId]);
  if (!Array.isArray(result.rows) || result.rows.length === 0 || result.rows.length > 256) throw Error('Invalid overdue summary');
  let count = 0;
  const byCurrency = [];
  const seen = new Set();
  for (const row of result.rows) {
    if (row.companyId !== companyId) throw Error('Overdue invoice tenant scope mismatch');
    if (row.currency === null && row.count === null && row.outstandingCents === null && result.rows.length === 1) continue;
    if (typeof row.currency !== 'string' || !CURRENCY.test(row.currency) || seen.has(row.currency)) throw Error('Invalid overdue currency');
    seen.add(row.currency);
    const n = safeCount(row.count), outstandingCents = safeCount(row.outstandingCents);
    if (n === 0 || outstandingCents < n) throw Error('Invalid overdue balance');
    count += n;
    if (!Number.isSafeInteger(count)) throw Error('Overdue count exceeds safe integer range');
    byCurrency.push(Object.freeze({ currency: row.currency, count: n, outstandingCents }));
  }
  return Object.freeze({ count, byCurrency: Object.freeze(byCurrency) });
}
