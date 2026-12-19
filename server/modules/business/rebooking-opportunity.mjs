import { reactivationDue } from '../marketing/workflows/outreach-rules.ts';

const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const date = v => v instanceof Date && Number.isFinite(v.getTime());

// Adapted from Field Service Workforce e74cfa4523de1fc33fa7c7b867cc90accecc2923,
// packages/workforce/starter-agents/rebooking/rebooking-due-date-candidates.mjs:
// historyInterval and median, using the native read-only tenant/customer/service snapshot.
// UTC calendar dates are explicitly advisory; no change to the existing elapsed
// time threshold, eligibility status, customer contact or approval authority.
const DAY_MS = 86400000;
function observedServiceCadence(days, completedAt) {
  if (!date(completedAt) || !Array.isArray(days) || days.length < 3 || days.length > 12) return null;
  const timestamps = [];
  for (const day of days) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const at = new Date(day + 'T00:00:00Z');
    if (!date(at) || at.toISOString().slice(0, 10) !== day) return null;
    timestamps.push(at.getTime());
  }
  timestamps.sort((a, b) => a - b);
  if (new Set(timestamps).size !== timestamps.length ||
      timestamps.at(-1) !== Date.parse(completedAt.toISOString().slice(0, 10) + 'T00:00:00Z')) return null;
  const gaps = timestamps.slice(1).map((at, i) => (at - timestamps[i]) / DAY_MS).sort((a, b) => a - b);
  const middle = Math.floor(gaps.length / 2);
  const intervalDays = gaps.length % 2 ? gaps[middle] : Math.round((gaps[middle - 1] + gaps[middle]) / 2);
  if (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 3650) return null;
  const next = new Date(timestamps.at(-1) + intervalDays * DAY_MS);
  if (!date(next) || !/^\d{4}-/.test(next.toISOString())) return null;
  return Object.freeze({ intervalDays, estimatedNextDate: next.toISOString().slice(0, 10),
    observedDaysCount: timestamps.length, method: 'median_history_gap_utc', advisoryOnly: true });
}

// One read-only snapshot of canonical CRM, quote, job, service and booking rows.
// An unbound booking is never treated as a verified customer identity; a matching
// contact handle only creates a reconciliation hold. No communications authority.
const SNAPSHOT_SQL = `WITH customer AS (
  SELECT id, company_id, email, phone FROM public.clients WHERE company_id=$1 AND id=$2
), latest AS (
  SELECT DISTINCT ON (q.service_id) q.service_id, w.id AS job_id, w.completed_at
  FROM customer c JOIN public.estimates q ON q.company_id=c.company_id AND q.client_id=c.id
  JOIN public.work_orders w ON w.company_id=q.company_id AND w.id=q.work_order_id AND w.client_id=c.id
  JOIN public.business_services s ON s.company_id=q.company_id AND s.id=q.service_id AND s.active
  WHERE q.status='approved' AND w.status='completed'
  ORDER BY q.service_id, w.completed_at DESC NULLS FIRST, w.id DESC
)
SELECT c.company_id AS "companyId", c.id AS "clientId", now() AS "assessedAt",
       l.service_id AS "serviceId", l.job_id AS "jobId", l.completed_at AS "completedAt", s.name AS "serviceName",
       ARRAY(SELECT DISTINCT to_char(wh.completed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')
         FROM public.estimates qh JOIN public.work_orders wh ON wh.company_id=qh.company_id
           AND wh.id=qh.work_order_id AND wh.client_id=qh.client_id
         WHERE qh.company_id=c.company_id AND qh.client_id=c.id AND qh.service_id=l.service_id
           AND qh.status='approved' AND wh.status='completed' AND wh.completed_at IS NOT NULL
           AND wh.completed_at<=now()
         ORDER BY 1 DESC LIMIT 12) AS "completedDays",
       EXISTS (SELECT 1 FROM public.estimates q JOIN public.work_orders w
         ON w.company_id=q.company_id AND w.id=q.work_order_id AND w.client_id=q.client_id
         WHERE q.company_id=c.company_id AND q.client_id=c.id AND q.service_id=l.service_id
           AND w.status IN ('draft','scheduled','in_progress')) AS "openJob",
       EXISTS (SELECT 1 FROM public.chatbot_appointments b JOIN public.chatbot_booking_customer_links bl
         ON bl.company_id=b.company_id AND bl.booking_id=b.id
         WHERE b.company_id=c.company_id AND bl.client_id=c.id AND b.ends_at>now()
           AND b.status IN ('confirmed','waitlisted') AND (b.service_id=l.service_id OR b.service_id IS NULL)) AS "activeBooking",
       EXISTS (SELECT 1 FROM public.chatbot_appointments b LEFT JOIN public.chatbot_booking_customer_links bl
         ON bl.company_id=b.company_id AND bl.booking_id=b.id
         WHERE b.company_id=c.company_id AND bl.booking_id IS NULL AND b.ends_at>now()
           AND b.status IN ('confirmed','waitlisted') AND (b.service_id=l.service_id OR b.service_id IS NULL)
           AND ((nullif(lower(btrim(c.email)),'') IS NOT NULL AND lower(btrim(b.customer_email))=lower(btrim(c.email)))
             OR (nullif(regexp_replace(c.phone,'[^0-9]','','g'),'') IS NOT NULL
                 AND regexp_replace(b.customer_phone,'[^0-9]','','g')=regexp_replace(c.phone,'[^0-9]','','g')))) AS "unboundBooking"
FROM customer c LEFT JOIN latest l ON true
LEFT JOIN public.business_services s ON s.company_id=c.company_id AND s.id=l.service_id
ORDER BY l.service_id LIMIT 101`;

/** Caller supplies a pinned tenant transaction after current owner/admin authorization.
 * Results are internal review suggestions, never consent, a booking or send approval. */
export async function readRebookingOpportunities(db, companyId, clientId, inactiveDays) {
  if (!uuid(companyId) || !uuid(clientId) || !Number.isInteger(inactiveDays) || inactiveDays < 1 || inactiveDays > 3650) throw new TypeError('Invalid rebooking scope');
  companyId = companyId.toLowerCase();
  clientId = clientId.toLowerCase();
  const { rows } = await db.query(SNAPSHOT_SQL, [companyId, clientId]);
  if (!rows.length) return null;
  if (rows.length > 101 || rows.some(r => r.companyId !== companyId || r.clientId !== clientId || !date(r.assessedAt) || r.assessedAt.getTime() !== rows[0].assessedAt.getTime())) throw Error('Invalid rebooking snapshot');
  const assessedAt = rows[0].assessedAt;
  const seen = new Set();
  const opportunities = rows.slice(0, 100).flatMap(r => {
    if (r.serviceId === null) {
      if (rows.length !== 1 || r.jobId !== null || r.completedAt !== null) throw Error('Invalid rebooking snapshot');
      return [];
    }
    if (!uuid(r.serviceId) || !uuid(r.jobId) || typeof r.serviceName !== 'string' || !r.serviceName.trim() || seen.has(r.serviceId) || ![r.openJob,r.activeBooking,r.unboundBooking].every(v => typeof v === 'boolean')) throw Error('Invalid rebooking snapshot');
    seen.add(r.serviceId);
    const validCompletion = date(r.completedAt) && r.completedAt <= assessedAt;
    const status = !validCompletion ? 'completion_unverified' : r.activeBooking ? 'existing_booking' : r.openJob ? 'open_job' : r.unboundBooking ? 'booking_identity_review' : !reactivationDue({ lastCompletedJobAt: r.completedAt, now: assessedAt, config: { inactiveDays } }) ? 'not_due' : 'due_for_review';
    return [{ serviceId: r.serviceId, serviceName: r.serviceName, lastCompletedJobId: r.jobId, lastCompletedAt: validCompletion ? r.completedAt.toISOString() : null, status,
      observedCadence: validCompletion ? observedServiceCadence(r.completedDays, r.completedAt) : null }];
  });
  return { companyId, clientId, inactiveDays, assessedAt: assessedAt.toISOString(), truncated: rows.length > 100, opportunities, sendAuthorized: false };
}
