// #613: canonical internal overdue-review effect, not a general staff-task writer.
// Run inside a live authorized withTenant transaction. Receipt and staff task
// commit together; no customer sends, invoice updates or separate task store.
import { inspectOverdueServiceInvoices } from './service-invoice-overdue.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const DAY = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
export const OVERDUE_REVIEW_TITLE = 'Overdue invoices to review';
const EFFECT = 'overdue_invoice_review';

function one(rows) {
  if (!Array.isArray(rows) || rows.length !== 1) throw Error('Invalid overdue review transaction result');
  return rows[0];
}
function receipt(row, companyId, reviewDay) {
  if (row.companyId !== companyId || row.effect !== EFFECT || row.reviewDay !== reviewDay ||
      typeof row.staffTaskId !== 'string' || !UUID.test(row.staffTaskId)) throw Error('Invalid overdue review receipt');
  return Object.freeze({ staffTaskId: row.staffTaskId, reviewDay });
}

export async function ensureOverdueReviewTask(client, companyId, actorId, runKey, minimumCount = 1) {
  if (typeof companyId !== 'string' || !UUID.test(companyId) ||
      typeof actorId !== 'string' || actorId.length < 1 || actorId.length > 255 ||
      typeof runKey !== 'string' || !HASH.test(runKey) || !Number.isInteger(minimumCount) || minimumCount < 1 || minimumCount > 1000) throw TypeError('Invalid overdue review identity');
  // Recheck and lock live membership/user in the same transaction as the write.
  const auth = one((await client.query(`SELECT nullif(current_setting('app.company_id',true),'')::uuid AS "companyId",
    public.business_actor_role($1,$2) AS role,
    to_char(now() AT TIME ZONE 'UTC','YYYY-MM-DD') AS "reviewDay"`, [companyId,actorId])).rows);
  if (auth.companyId !== companyId || !['owner','admin'].includes(auth.role)) throw Error('Overdue review authorization denied');
  const reviewDay = auth.reviewDay;
  if (typeof reviewDay !== 'string' || !DAY.test(reviewDay)) throw Error('Invalid overdue review day');
  // Semantic scope intentionally excludes workflow, version, step and trigger.
  // Serialize contenders for this effect before checking its durable receipt.
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
    [companyId + ':' + EFFECT + ':' + reviewDay]);
  const existing = (await client.query(`SELECT company_id AS "companyId",effect,
    review_day::text AS "reviewDay",staff_task_id AS "staffTaskId"
    FROM public.smart_task_effect_receipts
    WHERE company_id=$1 AND effect=$2 AND review_day=$3::date`, [companyId,EFFECT,reviewDay])).rows;
  if (existing.length) return Object.freeze({ status: 'existing', ...receipt(one(existing),companyId,reviewDay) });

  // Never trust a count from the trigger, a previous step, or a stale invoice.
  const summary = await inspectOverdueServiceInvoices(client,companyId);
  if (summary.count < minimumCount) return Object.freeze({ status: summary.count === 0 ? 'no_overdue' : 'below_threshold', reviewDay });

  const created = one((await client.query(`INSERT INTO public.staff_tasks
    (company_id,kind,title,description,priority)
    VALUES ($1,'staff',$2,$3,'normal')
    RETURNING id,company_id AS "companyId",kind`, [
    companyId,OVERDUE_REVIEW_TITLE,
    'Review current overdue service invoices. Outstanding invoice count at creation: ' + summary.count + '.',
  ])).rows);
  if (created.companyId !== companyId || created.kind !== 'staff' ||
      typeof created.id !== 'string' || !UUID.test(created.id)) throw Error('Invalid created staff task');
  const saved = one((await client.query(`INSERT INTO public.smart_task_effect_receipts
    (company_id,effect,review_day,staff_task_id,actor_user_id,run_key)
    VALUES ($1,$2,$3::date,$4,$5,$6)
    RETURNING company_id AS "companyId",effect,review_day::text AS "reviewDay",staff_task_id AS "staffTaskId"`,
    [companyId,EFFECT,reviewDay,created.id,actorId,runKey])).rows);
  const result = receipt(saved,companyId,reviewDay);
  if (result.staffTaskId !== created.id) throw Error('Overdue review receipt mismatch');
  return Object.freeze({ status: 'created', ...result });
}
