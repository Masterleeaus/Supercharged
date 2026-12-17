import type { Express, RequestHandler, Response } from 'express';
import type { AuthRequest } from '../../middleware/auth';
import { getCompanyScope, CompanyScopeError } from '../../middleware/company-scope.ts';
import { withTenant } from '../../infrastructure/database/tenant-context.ts';
import { inspectOverdueServiceInvoices } from '../../modules/business/service-invoice-overdue.mjs';
import { createOverdueSettings, OverdueSettingsError, type OverdueSettingsDeps } from '../../workforce/smart-tasks/overdue-settings.ts';
import type { OverdueRunHistoryRow } from '../../workforce/smart-tasks/overdue-settings.ts';

const phases=new Set(['ready','executing','awaiting_approval','completed','failed','cancelled','uncertain']);
function history(row:Record<string,unknown>):OverdueRunHistoryRow{
 if(typeof row.run_key!=='string'||!/^[0-9a-f]{64}$/.test(row.run_key)||typeof row.task_version!=='string'||!/^\d+\.\d+\.\d+$/.test(row.task_version)||row.task_version.length>64||typeof row.phase!=='string'||!phases.has(row.phase))throw Error('Invalid stored task run');
 const iso=(v:unknown)=>{if(typeof v!=='string'&&!(v instanceof Date))throw Error('Invalid timestamp');return new Date(v instanceof Date?v.getTime():v).toISOString();};
 const createdAt=iso(row.created_at),updatedAt=iso(row.updated_at);
 if(updatedAt<createdAt)throw Error('Invalid chronology');
 return {runRef:row.run_key,version:row.task_version,phase:row.phase as OverdueRunHistoryRow['phase'],createdAt,updatedAt};
}
export function registerSmartTaskObservabilityRoutes(app:Express,deps:OverdueSettingsDeps&{authenticate:RequestHandler}){
 const handle=(mode:'simulation'|'history'):RequestHandler=>async(req:AuthRequest,res:Response)=>{
  res.setHeader('Cache-Control','no-store');
  const actor=req.userId;
  if(typeof actor!=='string'||!actor||req.user?.id!==actor){res.status(401).json({error:'Authentication required'});return;}
  try{
   const companyId=getCompanyScope(req);
   if(Object.keys(req.query).length||(req.body!==undefined&&(req.body===null||typeof req.body!=='object'||Array.isArray(req.body)||Object.keys(req.body).length))){res.status(400).json({error:'invalid_request'});return;}
   // Use the native supported-definition settings boundary. The optional
   // minimumCount field is introduced by #1004; legacy canonical v1 is 1.
   const settings=mode==='simulation'?await createOverdueSettings({companyId,actorUserId:actor},deps).get():null;
   const data=await withTenant(deps.pool,companyId,async db=>{
    const roles=await db.query<{role:string}>('SELECT public.business_actor_role($1,$2) AS role',[companyId,actor]);
    if(roles.rows.length!==1||!['owner','admin'].includes(roles.rows[0].role))throw new OverdueSettingsError('forbidden');
    if(mode==='history'){
     const rows=await db.query<Record<string,unknown>>("SELECT run_key,task_version,phase,created_at,updated_at FROM public.smart_task_run_claims WHERE company_id=$1 AND task_id='job-completion' ORDER BY updated_at DESC,run_key DESC LIMIT 20",[companyId]);
     return {companyId,taskId:'job-completion',runs:rows.rows.map(history)};
    }
    if(!settings)throw Error('Settings unavailable');
    const head=await db.query<{revision:number;current_version:string;state:string}>("SELECT revision,current_version,state FROM public.smart_task_heads WHERE company_id=$1 AND task_id='overdue-invoice-check' FOR SHARE",[companyId]);
    if(head.rows.length>1||(head.rows[0]?.revision??null)!==settings.revision||(head.rows[0]?.current_version??null)!==settings.version||(head.rows[0]?.state??'not_configured')!==settings.state)throw new OverdueSettingsError('conflict');
    const minimumCount=(settings as typeof settings&{minimumCount?:number}).minimumCount??1;
    if(!Number.isInteger(minimumCount)||minimumCount<1||minimumCount>1000)throw Error('Invalid configuration');
    const summary=await inspectOverdueServiceInvoices(db,companyId);
    const receipts=await db.query<{present:boolean}>("SELECT EXISTS(SELECT 1 FROM public.smart_task_effect_receipts WHERE company_id=$1 AND effect='overdue_invoice_review' AND review_day=(now() AT TIME ZONE 'UTC')::date) AS present",[companyId]);
    if(receipts.rows.length!==1||typeof receipts.rows[0].present!=='boolean')throw Error('Receipt unavailable');
    const existingToday=receipts.rows[0].present;
    return {companyId,taskId:'overdue-invoice-check',revision:settings.revision,minimumCount,overdueCount:summary.count,existingToday,
     projection:summary.count<minimumCount?'below_threshold':existingToday?'existing_review':'would_create_review',readOnly:true,customerContact:false,modelCalls:0};
   },{appRole:'desk_app'});
   res.json({data});
  }catch(error){
   if(error instanceof CompanyScopeError){res.status(403).json({error:'Company scope required'});return;}
   if(error instanceof OverdueSettingsError){res.status(error.code==='forbidden'?403:error.code==='conflict'||error.code==='unsupported_definition'?409:503).json({error:error.code});return;}
   res.status(503).json({error:'Smart Task evidence unavailable'});
  }
 };
 app.get('/api/desk/business/smart-tasks/overdue-invoice-check/simulation',deps.authenticate,handle('simulation'));
 app.get('/api/desk/business/smart-tasks/job-completion/history',deps.authenticate,handle('history'));
}
