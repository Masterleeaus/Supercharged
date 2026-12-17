import {checkedOverdueHistory,type OverdueHistoryRow} from './overdue-task-settings.ts';
export const simulationPath='/api/desk/business/smart-tasks/overdue-invoice-check/simulation';
export const jobCompletionHistoryPath='/api/desk/business/smart-tasks/job-completion/history';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function fail():never{throw Error('Smart Task evidence could not be verified.');}
export type Simulation={revision:number|null;minimumCount:number;overdueCount:number;existingToday:boolean;projection:'below_threshold'|'existing_review'|'would_create_review'};
export function checkedSimulation(payload:unknown,companyId:string,revision:number|null):Simulation{
 if(!uuid.test(companyId)||!object(payload)||!object(payload.data))return fail();
 const d=payload.data;
 if(d.companyId!==companyId||d.taskId!=='overdue-invoice-check'||d.revision!==revision||d.readOnly!==true||d.customerContact!==false||d.modelCalls!==0||
 typeof d.minimumCount!=='number'||!Number.isInteger(d.minimumCount)||d.minimumCount<1||d.minimumCount>1000||typeof d.overdueCount!=='number'||!Number.isSafeInteger(d.overdueCount)||d.overdueCount<0||typeof d.existingToday!=='boolean')return fail();
 const projection=d.overdueCount<d.minimumCount?'below_threshold':d.existingToday?'existing_review':'would_create_review';
 if(d.projection!==projection)return fail();
 return {revision,minimumCount:d.minimumCount,overdueCount:d.overdueCount,existingToday:d.existingToday,projection};
}
export function checkedJobCompletionHistory(payload:unknown,companyId:string):OverdueHistoryRow[]{
 if(!object(payload)||!object(payload.data)||payload.data.companyId!==companyId||payload.data.taskId!=='job-completion')return fail();
 // Same strict durable checkpoint contract, with verified outcome identity.
 return checkedOverdueHistory({data:{...payload.data,taskId:'overdue-invoice-check'}},companyId);
}
