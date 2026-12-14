// Call inside an authorized withTenant transaction. Lock the job before any
// child read/write, and let errors roll back the entire transaction.
import {planVisitAssignment,planVisitTransition,planJobTransition} from './job-lifecycle.mjs';
import {unchangedBusinessRow} from './business-mutation-result.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function ids(...v){if(v.some(x=>typeof x!=='string'||!UUID.test(x)))throw TypeError('Invalid identity');}
const vc='id,company_id AS "companyId",work_order_id AS "workOrderId",assigned_user_id AS "assignedUserId",status,scheduled_start AS "scheduledStart",scheduled_end AS "scheduledEnd",arrived_at AS "arrivedAt",completed_at AS "completedAt",tech_notes AS "techNotes"';
async function lockJob(c,co,j){
 return (await c.query('SELECT id,company_id AS "companyId",status,completed_at AS "completedAt",now() AS "transactionTime" FROM work_orders WHERE company_id=$1 AND id=$2 FOR UPDATE',[co,j])).rows[0]??null;
}
async function lockVisit(c,co,j,v){
 return (await c.query('SELECT '+vc+' FROM visits WHERE company_id=$1 AND work_order_id=$2 AND id=$3 FOR UPDATE',[co,j,v])).rows[0]??null;
}
function returned(result){if(result.rows.length!==1)throw Error('Expected one updated record');return result.rows[0];}
export async function createJobVisit(c,co,j,start,end){
 ids(co,j);
 if(!(start instanceof Date)||!(end instanceof Date)||!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)throw TypeError('Invalid visit interval');
 const job=await lockJob(c,co,j);
 if(!job)return null;
 if(['completed','cancelled'].includes(job.status))throw Error('Job closed');
 return returned(await c.query('INSERT INTO visits(company_id,work_order_id,scheduled_start,scheduled_end) VALUES($1,$2,$3,$4) RETURNING '+vc,[co,j,start,end]));
}
export async function assignJobVisit(c,co,j,v,user){
 ids(co,j,v,user);
 const job=await lockJob(c,co,j);if(!job)return null;
 const visit=await lockVisit(c,co,j,v);if(!visit)return null;
 const active=(await c.query('SELECT public.business_staff_is_active($1,$2) AS active',[co,user])).rows[0]?.active===true;
 const plan=planVisitAssignment(co,job,visit,{companyId:co,userId:user,active});
 if(!plan)return unchangedBusinessRow(visit);
 return returned(await c.query('UPDATE visits SET assigned_user_id=$4,updated_at=now() WHERE company_id=$1 AND work_order_id=$2 AND id=$3 RETURNING '+vc,[co,j,v,plan.assignedUserId]));
}
export async function changeJobVisit(c,co,j,v,next,completionNote=null){
 ids(co,j,v);
 if(completionNote!==null&&(next!=='completed'||typeof completionNote!=='string'||!completionNote.trim()||completionNote.length>4000))throw TypeError('Invalid completion note');
 const job=await lockJob(c,co,j);if(!job)return null;
 const visit=await lockVisit(c,co,j,v);if(!visit)return null;
 const plan=planVisitTransition(co,job,visit,next,job.transactionTime);
 if(!plan)return unchangedBusinessRow(visit);
 return returned(await c.query('UPDATE visits SET status=$4,arrived_at=$5,completed_at=$6,tech_notes=$7,updated_at=now() WHERE company_id=$1 AND work_order_id=$2 AND id=$3 RETURNING '+vc,[co,j,v,plan.status,plan.arrivedAt??visit.arrivedAt,plan.completedAt??visit.completedAt,completionNote?.trim()??visit.techNotes]));
}
export async function changeWorkOrder(c,co,j,next){
 ids(co,j);
 const job=await lockJob(c,co,j);if(!job)return null;
 const rows=(await c.query('SELECT '+vc+' FROM visits WHERE company_id=$1 AND work_order_id=$2 ORDER BY id FOR UPDATE',[co,j])).rows;
 const snapshot={visits:rows,signoffs:[],criteria:[]};
 if(next==='completed'&&job.status!==next){
  snapshot.signoffs=(await c.query('SELECT s.id,s.company_id AS "companyId",s.visit_id AS "visitId",s.signer_name AS "signerName" FROM job_signoffs s JOIN visits v ON v.company_id=s.company_id AND v.id=s.visit_id WHERE v.company_id=$1 AND v.work_order_id=$2',[co,j])).rows;
  snapshot.criteria=(await c.query("SELECT c.disposition IS DISTINCT FROM 'optional' AS required,COALESCE(c.disposition IN ('ok','monitor','optional'),false) AS completed FROM visit_checklist_items c JOIN visits v ON v.company_id=c.company_id AND v.id=c.visit_id WHERE v.company_id=$1 AND v.work_order_id=$2 AND v.status<>'cancelled'",[co,j])).rows;
 }
 const plan=planJobTransition(co,job,next,job.transactionTime,snapshot);
 if(!plan){const {transactionTime,...row}=job;return unchangedBusinessRow(row);}
 return returned(await c.query('UPDATE work_orders SET status=$3,completed_at=$4,updated_at=now() WHERE company_id=$1 AND id=$2 RETURNING id,company_id AS "companyId",status,completed_at AS "completedAt"',[co,j,plan.status,plan.completedAt??job.completedAt]));
}
