// Adapted from Field Service Workforce packages/domain/src/completion-criteria.ts
// e74cfa4523de1fc33fa7c7b867cc90accecc2923, blob 8a7c765e0d588245c4783b85fda7347f96269f2c.
// Native evidence is strict boolean data; do not copy the donor's permissive legacy coercion.
// No new authority, checklist writer, or automatic completion.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function summary(required,completed,optional){
 if(![required,completed,optional].every(n=>Number.isSafeInteger(n)&&n>=0)||completed>required||!Number.isSafeInteger(required+optional))throw Error('Invalid completion criterion count');
 return Object.freeze({required,completed,outstanding:required-completed,optional});
}
export function summarizeCompletionCriteria(criteria){
 if(!Array.isArray(criteria))throw Error('Completion snapshot required');
 let required=0,completed=0,optional=0;
 for(const c of criteria){
  if(!c||typeof c.required!=='boolean'||typeof c.completed!=='boolean')throw Error('Invalid completion criterion');
  if(c.required){required++;if(c.completed)completed++;}
  else optional++;
 }
 return summary(required,completed,optional);
}
// Donor allRequiredCriteriaMet, using the same validated counts as the review.
export function allRequiredCriteriaMet(criteria){
 return summarizeCompletionCriteria(criteria).outstanding===0;
}
function count(raw){
 if(typeof raw!=='string'||!/^(0|[1-9][0-9]*)$/.test(raw))throw Error('Invalid completion criterion count');
 const n=Number(raw);
 if(!Number.isSafeInteger(n))throw Error('Invalid completion criterion count');
 return n;
}
// Called only inside the existing authorized completion review, after its job lock.
// Mirror the canonical checklist dispositions and exclude cancelled visits.
// Aggregate at the database, without returning labels, notes or individual IDs.
export async function readCompletionCriteriaSummary(db,companyId,jobId){
 if(typeof companyId!=='string'||!UUID.test(companyId)||typeof jobId!=='string'||!UUID.test(jobId))throw TypeError('Invalid completion identity');
 const rows=(await db.query(`WITH scope AS (SELECT nullif(current_setting('app.company_id',true),'')::uuid AS company_id)
 SELECT scope.company_id AS "companyId",
 count(c.id) FILTER (WHERE c.disposition IS DISTINCT FROM 'optional')::text AS required,
 count(c.id) FILTER (WHERE c.disposition IN ('ok','monitor'))::text AS completed,
 count(c.id) FILTER (WHERE c.disposition='optional')::text AS optional
 FROM scope LEFT JOIN public.visits v ON v.company_id=scope.company_id AND v.company_id=$1 AND v.work_order_id=$2 AND v.status<>'cancelled'
 LEFT JOIN public.visit_checklist_items c ON c.company_id=v.company_id AND c.visit_id=v.id
 GROUP BY scope.company_id`,[companyId,jobId])).rows;
 if(!Array.isArray(rows)||rows.length!==1||rows[0].companyId!==companyId)throw Error('Invalid completion criterion scope');
 const row=rows[0];
 return summary(count(row.required),count(row.completed),count(row.optional));
}
