// Native field completion: read canonical assignment evidence and delegate writes
// to the existing locked visit lifecycle. Caller is the authorized tenant handler.
import {changeJobVisit} from './job-visit-store.mjs';
import {BusinessHttpError} from './business-http.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=v=>typeof v==='string'&&UUID.test(v);
const revision=v=>typeof v==='string'&&/^\d{1,15}\.\d{6}$/.test(v);
const fields='v.id,v.company_id AS "companyId",v.work_order_id AS "jobId",v.assigned_user_id AS "assignedUserId",v.status,j.status AS "jobStatus",j.title,extract(epoch FROM v.updated_at)::text AS revision,v.completed_at AS "completedAt",v.tech_notes AS "completionNote"';
const join=' FROM visits v JOIN work_orders j ON j.company_id=v.company_id AND j.id=v.work_order_id';
function ids(...values){if(!values.every(id))throw TypeError('Invalid identity');}
export async function listOfflineVisits(c,co){
 ids(co);
 return (await c.query('SELECT '+fields+join+" WHERE v.company_id=$1 AND v.status='in_progress' AND j.status='in_progress' AND v.assigned_user_id IS NOT NULL AND public.business_staff_is_active(v.company_id,v.assigned_user_id) ORDER BY v.scheduled_start,v.id LIMIT 100",[co])).rows;
}
export async function readOfflineVisit(c,co,j,v){
 ids(co,j,v);
 return (await c.query('SELECT '+fields+join+' WHERE v.company_id=$1 AND v.work_order_id=$2 AND v.id=$3',[co,j,v])).rows[0]??null;
}
export async function completeOfflineVisit(c,co,j,v,input){
 ids(co,j,v,input?.assignedUserId);
 if(!revision(input.revision)||typeof input.note!=='string'||!input.note.trim()||input.note.length>4000)throw TypeError('Invalid completion evidence');
 const note=input.note.trim();
 // Same job-before-visit order as the canonical writer. No time-of-check gap.
 const job=(await c.query('SELECT id FROM work_orders WHERE company_id=$1 AND id=$2 FOR UPDATE',[co,j])).rows[0];
 if(!job)return null;
 const current=(await c.query('SELECT '+fields+join+' WHERE v.company_id=$1 AND v.work_order_id=$2 AND v.id=$3 FOR UPDATE OF v',[co,j,v])).rows[0];
 if(!current)return null;
 const conflict=()=>{throw new BusinessHttpError(409,'Visit evidence or assignment changed. Reconcile the recorded visit before submitting again.');};
 if(current.companyId!==co||current.jobId!==j||current.id!==v||current.assignedUserId!==input.assignedUserId)return conflict();
 // A confirmed desired outcome is not evidence this particular device caused it.
 if(current.status==='completed'){
  if(current.completionNote!==note||!current.completedAt)return conflict();
  return {outcome:'already-recorded',visit:current};
 }
 if(current.revision!==input.revision||current.status!=='in_progress'||current.jobStatus!=='in_progress')return conflict();
 if((await c.query('SELECT public.business_staff_is_active($1,$2) AS active',[co,input.assignedUserId])).rows[0]?.active!==true)return conflict();
 const changed=await changeJobVisit(c,co,j,v,'completed',note);
 if(!changed||changed.status!=='completed'||changed.techNotes!==note||changed.assignedUserId!==input.assignedUserId)throw Error('Completion outcome mismatch');
 const visit=await readOfflineVisit(c,co,j,v);
 if(!visit||visit.status!=='completed'||visit.completionNote!==note||visit.assignedUserId!==input.assignedUserId||!visit.completedAt)throw Error('Completion readback mismatch');
 return {outcome:'committed',visit};
}
