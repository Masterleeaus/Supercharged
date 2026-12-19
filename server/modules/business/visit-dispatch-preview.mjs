/**
 * Native read-only dispatch preview. Behavioral source:
 * Titan-Zero-Field-Service-Workforce/packages/workforce/scheduling/
 * workforce-scheduling-conflict-evaluator.mjs, e74cfa4523de1fc33fa7c7b867cc90accecc2923.
 * Uses the canonical company staff directory and persisted visit windows.
 * No inferred capacity, travel, competency, working hours or assignment authority.
 */
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readVisitDispatchPreview(client, companyId, actor, input) {
  const { jobId, visitId, search = '', limit = 100, offset = 0 } = input;
  if (![companyId, jobId, visitId].every(id => typeof id === 'string' && uuid.test(id)) ||
      typeof actor !== 'string' || !actor || actor.length > 255 ||
      typeof search !== 'string' || search.length > 100 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
      !Number.isSafeInteger(offset) || offset < 0 || offset > 100000) {
    throw new TypeError('Invalid dispatch preview request');
  }
  // One statement/snapshot. Exclude the target visit itself; adjacent half-open
  // intervals are valid. Same active statuses and interval predicate as assignment.
  const result = await client.query(`
    SELECT v.company_id AS "companyId", v.work_order_id AS "jobId",
           v.id AS "visitId", v.scheduled_start AS "scheduledStart",
           v.scheduled_end AS "scheduledEnd", candidates.rows
    FROM visits v
    JOIN work_orders j ON j.company_id=v.company_id AND j.id=v.work_order_id
    CROSS JOIN LATERAL (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id',s.id,'name',s.name,'companyId',s."companyId",'role',s.role,
        'overlap',EXISTS(
          SELECT 1 FROM visits other
          WHERE other.company_id=v.company_id AND other.assigned_user_id=s.id::uuid
            AND other.id<>v.id AND other.status IN ('scheduled','arrived','in_progress')
            AND other.scheduled_start<v.scheduled_end AND other.scheduled_end>v.scheduled_start
        )
      ) ORDER BY lower(s.name),s.id),'[]'::jsonb) AS rows
      FROM public.business_list_staff($1,$2,$5,$6,$7) s
    ) candidates
    WHERE v.company_id=$1 AND v.work_order_id=$3 AND v.id=$4
      AND v.status='scheduled' AND j.status NOT IN ('completed','cancelled')
  `, [companyId,actor,jobId,visitId,search.trim(),limit,offset]);
  if (!result.rows.length) return null;
  if (result.rows.length !== 1) throw Error('Invalid dispatch snapshot');
  const row = result.rows[0];
  if (row.companyId !== companyId.toLowerCase() ||
      row.jobId !== jobId.toLowerCase() || row.visitId !== visitId.toLowerCase() ||
      !(row.scheduledStart instanceof Date) || !(row.scheduledEnd instanceof Date) ||
      !Number.isFinite(row.scheduledStart.getTime()) ||
      !Number.isFinite(row.scheduledEnd.getTime()) ||
      row.scheduledEnd <= row.scheduledStart ||
      !Array.isArray(row.rows) || row.rows.length > limit) {
    throw Error('Invalid dispatch snapshot');
  }
  const seen = new Set();
  const candidates = row.rows.map(staff => {
    if (!staff || staff.companyId !== row.companyId ||
        typeof staff.id !== 'string' || !uuid.test(staff.id) ||
        staff.id !== staff.id.toLowerCase() || seen.has(staff.id) ||
        typeof staff.name !== 'string' ||
        !['owner','admin','member'].includes(staff.role) ||
        typeof staff.overlap !== 'boolean') throw Error('Invalid dispatch candidate');
    seen.add(staff.id);
    return {id:staff.id,name:staff.name,companyId:staff.companyId,role:staff.role,
      conflict:staff.overlap ? 'overlapping_active_visit' : 'no_visit_overlap_observed'};
  });
  return {companyId:row.companyId,jobId:row.jobId,visitId:row.visitId,
    scheduledStart:row.scheduledStart.toISOString(),scheduledEnd:row.scheduledEnd.toISOString(),
    offset,limit,rows:candidates,checkedScope:'overlapping_active_visits_only',
    proposalOnly:true,grantsAuthority:false};
}
