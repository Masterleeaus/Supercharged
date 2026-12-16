/** Client contract for the one native overdue invoice outcome. Server authority
 * is unchanged; the client checks the selected company and revision before any
 * confirmed change and never substitutes a different task or tenant. */
export const OVERDUE_TASK_PATH = "/api/desk/business/smart-tasks/overdue-invoice-check";
export type OverdueState = "not_configured" | "draft" | "active" | "paused" | "cancelled";
export interface OverdueTaskView {
  companyId:string;
  taskId:"overdue-invoice-check";
  state:OverdueState;
  revision:number|null;
  version:string|null;
  scheduleRegistered:boolean;
  timezone:string|null;
  at:"09:00";
  customerContact:false;
  rolloutEnabled:boolean;
}
export type OverdueTaskChange =
  | { action:"activate";expectedRevision:number|null;confirmed:true }
  | { action:"pause";expectedRevision:number };
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const revision=(value:unknown):value is number=>typeof value==="number"&&Number.isInteger(value)&&value>0&&value<2147483647;
function fail():never {throw new Error("Smart Task settings could not be verified. Reload before changing them.");}
function object(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==="object"&&!Array.isArray(value);}
export function checkedOverdueTask(payload:unknown,companyId:string):OverdueTaskView {
  if(!uuid.test(companyId)||!object(payload)||!object(payload.data))return fail();
  const v=payload.data;
  if(v.companyId!==companyId||v.taskId!=="overdue-invoice-check"||
      typeof v.state!=="string"||!["not_configured","draft","active","paused","cancelled"].includes(v.state)||
      typeof v.scheduleRegistered!=="boolean"||typeof v.rolloutEnabled!=="boolean"||
      v.at!=="09:00"||v.customerContact!==false)return fail();
  if(v.state==="not_configured"){
    if(v.revision!==null||v.version!==null)return fail();
  }else if(!revision(v.revision)||v.version!=="1.0.0")return fail();
  if(v.scheduleRegistered){
    if(v.state!=="active"||typeof v.timezone!=="string"||!v.timezone||v.timezone.length>64)return fail();
    try{new Intl.DateTimeFormat("en",{timeZone:v.timezone});}catch{return fail();}
  }else if(v.timezone!==null)return fail();
  return {companyId,taskId:"overdue-invoice-check",state:v.state as OverdueState,
    revision:v.revision as number|null,version:v.version as string|null,scheduleRegistered:v.scheduleRegistered,
    timezone:v.timezone as string|null,at:"09:00",customerContact:false,rolloutEnabled:v.rolloutEnabled};
}
export function nextOverdueAction(view:OverdueTaskView):"activate"|"pause"|null{
  if(view.state==="active")return "pause";
  if(view.rolloutEnabled&&["not_configured","draft","paused"].includes(view.state))return "activate";
  return null;
}
export function overdueChangePayload(confirmed:OverdueTaskView,fresh:OverdueTaskView):OverdueTaskChange{
  // Confirmation is specific to the observed state and rollout. A refreshed
  // different revision or company is not consent to a different operation.
  if(JSON.stringify(confirmed)!==JSON.stringify(fresh))return fail();
  const action=nextOverdueAction(fresh);
  if(action==="activate")return {action,expectedRevision:fresh.revision,confirmed:true};
  if(action==="pause"&&revision(fresh.revision))return {action,expectedRevision:fresh.revision};
  return fail();
}
export function checkedOverdueChange(payload:unknown,previous:OverdueTaskView,change:OverdueTaskChange):OverdueTaskView{
  const result=checkedOverdueTask(payload,previous.companyId);
  const expected=change.expectedRevision===null?2:change.expectedRevision+1;
  if(result.revision!==expected)return fail();
  if(change.action==="activate"&&(result.state!=="active"||!result.scheduleRegistered))return fail();
  if(change.action==="pause"&&(result.state!=="paused"||result.scheduleRegistered))return fail();
  return result;
}

export const OVERDUE_PREVIEW_PATH=OVERDUE_TASK_PATH+"/preview";
export type OverdueRequestPreview={kind:"unsupported"}|{kind:"matched";settings:OverdueTaskView;objective:string;steps:{description:string;approvalRequired:boolean}[]};
export function checkedOverduePreview(payload:unknown,companyId:string):OverdueRequestPreview{
  if(!uuid.test(companyId)||!object(payload)||!object(payload.data)||payload.data.companyId!==companyId)return fail();
  const v=payload.data;
  if(v.kind==="unsupported")return {kind:"unsupported"};
  if(v.kind!=="matched"||v.requiresConfirmation!==true||typeof v.objective!=="string"||!v.objective||v.objective.length>500||
    !Array.isArray(v.steps)||!v.steps.length||v.steps.length>20)return fail();
  const steps=v.steps.map(step=>{
    if(!object(step)||typeof step.description!=="string"||!step.description||step.description.length>500||typeof step.approvalRequired!=="boolean")return fail();
    return {description:step.description,approvalRequired:step.approvalRequired};
  });
  return {kind:"matched",settings:checkedOverdueTask({data:v.settings},companyId),objective:v.objective,steps};
}
