// Q16: a read-only exception candidate, never an invoice or task writer.
// Call only with an authorized, tenant-pinned transaction; recheck before dispatch.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId = value => typeof value === "string" && UUID.test(value);

export async function findMissingJobInvoice(client, companyId, jobId, graceMinutes) {
  if (!validId(companyId) || !validId(jobId) || !Number.isSafeInteger(graceMinutes) || graceMinutes < 1 || graceMinutes > 43200) {
    throw new TypeError("Invalid invoice exception request");
  }
  const company = companyId.toLowerCase();
  const job = jobId.toLowerCase();
  const result = await client.query(`SELECT j.id, j.company_id AS "companyId", j.completed_at AS "completedAt"
    FROM public.work_orders j
    WHERE j.company_id = $1 AND j.id = $2
      AND j.company_id = nullif(current_setting('app.company_id', true), '')::uuid
      AND j.status = 'completed' AND j.completed_at IS NOT NULL
      AND j.completed_at <= now() - ($3::integer * interval '1 minute')
      AND NOT EXISTS (SELECT 1 FROM public.service_invoices i
        WHERE i.company_id = j.company_id AND i.work_order_id = j.id)`, [company, job, graceMinutes]);
  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  if (result.rows.length !== 1 || row.id !== job || row.companyId !== company ||
      !(row.completedAt instanceof Date) || !Number.isFinite(row.completedAt.getTime())) {
    throw new Error("Invalid invoice exception projection");
  }
  return Object.freeze({ companyId: company, jobId: job, completedAt: row.completedAt.toISOString(),
    reason: "completed_job_missing_invoice", effectKey: `job.missing_invoice:${company}:${job}` });
}
