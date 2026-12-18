/** Client contract for the one native overdue invoice outcome. Server authority
 * is unchanged; the client checks the selected company and revision before any
 * confirmed change and never substitutes a different task or tenant. */
export const OVERDUE_TASK_PATH = "/api/desk/business/smart-tasks/overdue-invoice-check";
/** The daily internal review tasks that share this contract (#613). */
export type ReviewTaskId = "overdue-invoice-check" | "quote-follow-up";
export const REVIEW_TASK_AT: Readonly<Record<ReviewTaskId,string>> = Object.freeze({"overdue-invoice-check":"09:00","quote-follow-up":"09:30"});
export type OverdueState = "not_configured" | "draft" | "active" | "paused" | "cancelled";
export interface OverdueTaskView {
  companyId:string;
  taskId:ReviewTaskId;
  state:OverdueState;
  revision:number|null;
  version:string|null;
  scheduleRegistered:boolean;
  timezone:string|null;
  at:string;
  minimumCount:number;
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
export function checkedOverdueTask(payload:unknown,companyId:string,taskId:ReviewTaskId="overdue-invoice-check"):OverdueTaskView {
  if(!uuid.test(companyId)||!object(payload)||!object(payload.data)||!Object.hasOwn(REVIEW_TASK_AT,taskId))return fail();
  const v=payload.data,at=REVIEW_TASK_AT[taskId];
  if(v.companyId!==companyId||v.taskId!==taskId||
      typeof v.state!=="string"||!["not_configured","draft","active","paused","cancelled"].includes(v.state)||
      typeof v.scheduleRegistered!=="boolean"||typeof v.rolloutEnabled!=="boolean"||
      v.at!==at||v.customerContact!==false)return fail();
  if(v.state==="not_configured"){
    if(v.revision!==null||v.version!==null)return fail();
  }else if(!revision(v.revision)||typeof v.version!=="string"||!/^1\.0\.(0|[1-9][0-9]{0,8})$/.test(v.version))return fail();
  const minimumCount=v.minimumCount===undefined&&(v.version==='1.0.0'||v.state==='not_configured')?1:v.minimumCount;
  if(typeof minimumCount!=="number"||!Number.isInteger(minimumCount)||minimumCount<1||minimumCount>1000||((v.version==="1.0.0"||v.state==="not_configured")&&minimumCount!==1))return fail();
  if(v.scheduleRegistered){
    if(v.state!=="active"||typeof v.timezone!=="string"||!v.timezone||v.timezone.length>64)return fail();
    try{new Intl.DateTimeFormat("en",{timeZone:v.timezone});}catch{return fail();}
  }else if(v.timezone!==null)return fail();
  return {companyId,taskId,state:v.state as OverdueState,
    revision:v.revision as number|null,version:v.version as string|null,scheduleRegistered:v.scheduleRegistered,
    timezone:v.timezone as string|null,at,minimumCount,customerContact:false,rolloutEnabled:v.rolloutEnabled};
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
  const result=checkedOverdueTask(payload,previous.companyId,previous.taskId);
  const expected=change.expectedRevision===null?2:change.expectedRevision+1;
  if(result.revision!==expected)return fail();
  if(change.action==="activate"&&(result.state!=="active"||!result.scheduleRegistered))return fail();
  if(change.action==="pause"&&(result.state!=="paused"||result.scheduleRegistered))return fail();
  return result;
}

export const OVERDUE_PREVIEW_PATH=OVERDUE_TASK_PATH+"/preview";
export const OVERDUE_CONFIGURATION_PATH=OVERDUE_TASK_PATH+"/configuration";
export type OverdueRequestPreview={kind:"unsupported"}|({kind:"matched"}|{kind:"custom";minimumCount:number;source:"model"|"deterministic"})&{settings:OverdueTaskView;objective:string;steps:{description:string;approvalRequired:boolean}[]};
export function checkedOverduePreview(payload:unknown,companyId:string):OverdueRequestPreview{
  if(!uuid.test(companyId)||!object(payload)||!object(payload.data)||payload.data.companyId!==companyId)return fail();
  const v=payload.data;
  if(v.kind==="unsupported")return {kind:"unsupported"};
  if((v.kind!=="matched"&&v.kind!=="custom")||v.requiresConfirmation!==true||typeof v.objective!=="string"||!v.objective||v.objective.length>500||
    !Array.isArray(v.steps)||!v.steps.length||v.steps.length>20)return fail();
  const steps=v.steps.map(step=>{
    if(!object(step)||typeof step.description!=="string"||!step.description||step.description.length>500||typeof step.approvalRequired!=="boolean")return fail();
    return {description:step.description,approvalRequired:step.approvalRequired};
  });
  const shared={settings:checkedOverdueTask({data:v.settings},companyId),objective:v.objective,steps};
  if(v.kind==="custom"){
    if(typeof v.minimumCount!=="number"||!Number.isInteger(v.minimumCount)||v.minimumCount<1||v.minimumCount>1000||!["model","deterministic"].includes(String(v.source)))return fail();
    return {...shared,kind:"custom",minimumCount:v.minimumCount,source:v.source as "model"|"deterministic"};
  }
  return {...shared,kind:"matched"};
}

export const OVERDUE_HISTORY_PATH=OVERDUE_TASK_PATH+"/history";
export const overdueRunPhases=["ready","executing","awaiting_approval","completed","failed","cancelled","uncertain"] as const;
export type OverdueRunPhase=typeof overdueRunPhases[number];
export type OverdueHistoryRow={runRef:string;version:string;phase:OverdueRunPhase;createdAt:string;updatedAt:string};
export function checkedOverdueHistory(payload:unknown,companyId:string,taskId:ReviewTaskId="overdue-invoice-check"):OverdueHistoryRow[]{
  if(!uuid.test(companyId)||!object(payload)||!object(payload.data)||payload.data.companyId!==companyId||payload.data.taskId!==taskId||
    !Array.isArray(payload.data.runs)||payload.data.runs.length>20)return fail();
  const seen=new Set<string>();
  const iso=(value:unknown):value is string=>{
    if(typeof value!=="string")return false;
    try{return new Date(value).toISOString()===value;}catch{return false;}
  };
  return payload.data.runs.map(row=>{
    if(!object(row)||typeof row.runRef!=="string"||!/^[0-9a-f]{64}$/.test(row.runRef)||seen.has(row.runRef)||
      typeof row.version!=="string"||row.version.length>64||!/^\d+\.\d+\.\d+$/.test(row.version)||
      !overdueRunPhases.includes(row.phase as OverdueRunPhase)||!iso(row.createdAt)||!iso(row.updatedAt)||
      Date.parse(row.updatedAt)<Date.parse(row.createdAt))return fail();
    seen.add(row.runRef);
    return {runRef:row.runRef,version:row.version,phase:row.phase as OverdueRunPhase,createdAt:row.createdAt,updatedAt:row.updatedAt};
  });
}
export const overdueRunLabel:Record<OverdueRunPhase,string>={
  ready:"Waiting to continue",executing:"Step in progress",awaiting_approval:"Awaiting approval",completed:"Completed",
  failed:"Failed — review required",cancelled:"Cancelled",uncertain:"Uncertain — check recorded effects before retrying"
};

export function overdueConfigurationPayload(preview:Extract<OverdueRequestPreview,{kind:"custom"}>,fresh:OverdueTaskView){
 if(JSON.stringify(preview.settings)!==JSON.stringify(fresh)||!["not_configured","draft","paused"].includes(fresh.state))return fail();
 return {minimumCount:preview.minimumCount,expectedRevision:fresh.revision,confirmed:true};
}
export function checkedOverdueConfiguration(payload:unknown,previous:OverdueTaskView,minimumCount:number){
 const current=checkedOverdueTask(payload,previous.companyId,previous.taskId);
 const revision=(previous.revision??1)+(previous.minimumCount===minimumCount?0:1);
 if(current.revision!==revision||current.minimumCount!==minimumCount||current.scheduleRegistered||
    current.state!==(previous.state==="not_configured"?"draft":previous.state))return fail();
 return current;
}
