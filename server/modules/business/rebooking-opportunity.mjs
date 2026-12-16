import { reactivationDue } from '../marketing/workflows/outreach-rules.ts';

const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const date = v => v instanceof Date && Number.isFinite(v.getTime());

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
    return [{ serviceId: r.serviceId, serviceName: r.serviceName, lastCompletedJobId: r.jobId, lastCompletedAt: validCompletion ? r.completedAt.toISOString() : null, status }];
  });
  return { companyId, clientId, inactiveDays, assessedAt: assessedAt.toISOString(), truncated: rows.length > 100, opportunities, sendAuthorized: false };
}
