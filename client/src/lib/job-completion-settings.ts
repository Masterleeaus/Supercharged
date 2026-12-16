export const JOB_COMPLETION_SETTINGS_PATH="/api/desk/business/smart-tasks/job-completion";
export type JobCompletionSettingsView={companyId:string;taskId:"job-completion";manualOnly:true;state:"not_configured"|"draft"|"active"|"paused"|"cancelled";revision:number|null;version:string|null;customerContact:false;automaticInvoice:false};
export type JobCompletionSettingsChange={action:"activate"|"pause";expectedRevision:number|null;confirmed:true};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
function fail():never{throw Error("Job Completion settings could not be verified. Reload before changing them.");}
export function checkedJobCompletionSettings(payload:unknown,companyId:string):JobCompletionSettingsView{
  if(!uuid.test(companyId)||!object(payload)||!object(payload.data))return fail();
  const v=payload.data;
  if(v.companyId!==companyId||v.taskId!=="job-completion"||v.manualOnly!==true||v.customerContact!==false||v.automaticInvoice!==false||
    typeof v.state!=="string"||!["not_configured","draft","active","paused","cancelled"].includes(v.state))return fail();
  if(v.state==="not_configured"){
    if(v.revision!==null||v.version!==null)return fail();
  }else if(typeof v.revision!=="number"||!Number.isInteger(v.revision)||v.revision<1||v.revision>=2147483647||v.version!=="1.0.0")return fail();
  return {companyId,taskId:"job-completion",manualOnly:true,state:v.state as JobCompletionSettingsView["state"],revision:v.revision as number|null,version:v.version as string|null,customerContact:false,automaticInvoice:false};
}
export function jobCompletionAction(view:JobCompletionSettingsView):"activate"|"pause"|null{
  if(view.state==="active")return "pause";
  if(["not_configured","draft","paused"].includes(view.state))return "activate";
  return null;
}
export function jobCompletionChange(confirmed:JobCompletionSettingsView,fresh:JobCompletionSettingsView):JobCompletionSettingsChange{
  if(JSON.stringify(confirmed)!==JSON.stringify(fresh))return fail();
  const action=jobCompletionAction(fresh);if(!action)return fail();
  return {action,expectedRevision:fresh.revision,confirmed:true};
}
export function checkedJobCompletionChange(payload:unknown,previous:JobCompletionSettingsView,change:JobCompletionSettingsChange){
  const result=checkedJobCompletionSettings(payload,previous.companyId);
  if(result.revision!==(change.expectedRevision===null?2:change.expectedRevision+1)||result.state!==(change.action==="activate"?"active":"paused"))return fail();
  return result;
}
