import {useEffect,useRef,useState} from "react";
import { JobCompletionHistory } from "./SmartTaskSimulation";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Card} from "@/components/ui/card";
import {apiRequest} from "@/lib/queryClient";
import {AuthStorage} from "@/lib/auth-storage";
import {checkedWorkspaceAuthorization} from "@/lib/workspace-company-request";
import {JOB_COMPLETION_SETTINGS_PATH,checkedJobCompletionSettings,jobCompletionAction,jobCompletionChange,checkedJobCompletionChange,type JobCompletionSettingsView,JOB_COMPLETION_MODE_PATH,jobCompletionModeChange,checkedJobCompletionModeChange,type CompletionMode} from "@/lib/job-completion-settings";
export function JobCompletionSettings({companyId,actorId}:{companyId:string;actorId:string}){
 const scope={expectedCompanyId:companyId,expectedActorId:actorId};
 const client=useQueryClient();
 const [modeChoice,setModeChoice]=useState<{mode:CompletionMode;confirmed:JobCompletionSettingsView}|null>(null);
 const [confirmation,setConfirmation]=useState<JobCompletionSettingsView|null>(null);
 const [busy,setBusy]=useState(false),[lost,setLost]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const running=useRef(false);
 function verify(){checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);}
 async function read(){verify();const payload:unknown=await (await apiRequest("GET",JOB_COMPLETION_SETTINGS_PATH,undefined,scope)).json();verify();return checkedJobCompletionSettings(payload,companyId);}
 const query=useQuery({queryKey:["job-completion-settings",companyId,actorId],queryFn:read,enabled:!lost,retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
 useEffect(()=>{
  const check=()=>{try{checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);}catch{setLost(true);setModeChoice(null);setConfirmation(null);setNotice("");}};
  check();window.addEventListener("storage",check);window.addEventListener("focus",check);
  return()=>{window.removeEventListener("storage",check);window.removeEventListener("focus",check);};
 },[companyId,actorId]);
 const current=query.isSuccess&&query.isFetchedAfterMount?query.data:null,action=current?jobCompletionAction(current):null;
 const locked=busy||query.isFetching||lost;
 async function refresh(){await Promise.all([query.refetch(),client.invalidateQueries({queryKey:["business-job-completion-review",companyId,actorId]}),client.invalidateQueries({queryKey:["job-completion-history",companyId,actorId]})]);}
 async function confirmMode(){
  if(!modeChoice||locked||running.current)return;
  running.current=true;setBusy(true);setError("");setNotice("");
  try{
   const fresh=await read(),body=jobCompletionModeChange(modeChoice.mode,modeChoice.confirmed,fresh);
   verify();const payload:unknown=await(await apiRequest("PUT",JOB_COMPLETION_MODE_PATH,body,scope)).json();verify();
   checkedJobCompletionModeChange(payload,fresh,modeChoice.mode);
   setNotice("Review mode saved. Enable separately when ready.");
  }catch{setError("Mode change could not be verified. Reload Settings.");}
  finally{setModeChoice(null);try{await refresh();}finally{running.current=false;setBusy(false);}}
 }
 async function confirm(){
  if(!confirmation||locked||running.current)return;
  running.current=true;setBusy(true);setError("");setNotice("");
  try{
   const fresh=await read(),change=jobCompletionChange(confirmation,fresh);
   verify();const payload:unknown=await (await apiRequest("PUT",JOB_COMPLETION_SETTINGS_PATH,change,scope)).json();
   verify();const result=checkedJobCompletionChange(payload,fresh,change);
   setNotice(result.state==="active"?(result.manualOnly?"Manual review enabled. No job was processed.":"Automatic internal review enabled. Processing occurs on the scheduler."):"Job Completion paused.");
  }catch{setError("Settings changed or the save could not be verified. Reload before confirming another change.");}
  finally{setConfirmation(null);try{await refresh();}finally{running.current=false;setBusy(false);}}
 }
 if(lost)return <p role="alert">Your company or user session changed. Reload Settings.</p>;
 try{verify();}catch{return <p role="alert">Your company or user session changed. Reload Settings.</p>;}
 return <Card className="space-y-3 p-4 md:p-6" data-testid="job-completion-settings">
  <h2 className="text-lg font-semibold">Job Completion</h2>
  <p className="text-sm text-muted-foreground">Review recorded completion evidence and invoice readiness. Manual review is the default. Optional automatic review creates eligible internal staff tasks only; no invoices, customer messages or AI usage.</p>
  {query.isPending&&<p role="status">Checking saved settings…</p>}
  {query.isError&&<p role="alert">Job Completion settings unavailable.</p>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {current&&<p className="font-medium">{current.state==="active"?(current.manualOnly?"Manual review enabled":current.automaticAvailable?"Automatic review enabled":"Automatic mode saved — execution unavailable"):current.state==="paused"?"Paused":current.state==="cancelled"?"Cancelled":"Not enabled"}</p>}
  {current&&<div className="space-y-2 rounded border p-3">
   <p className="font-medium">Review mode: {current.manualOnly?"Manual":"Automatic internal review"}</p>
   {!current.automaticAvailable&&<p className="text-sm text-muted-foreground">Automatic review is not available for this business. Manual review remains available.</p>}
   {current.state==="active"&&<p className="text-sm">Pause before changing the review mode.</p>}
   {["not_configured","draft","paused"].includes(current.state)&&<Button variant="outline" disabled={locked||!!confirmation||!!modeChoice||(current.manualOnly&&!current.automaticAvailable)} onClick={()=>{setModeChoice({mode:current.manualOnly?"automatic":"manual",confirmed:current});setNotice("");setError("");}}>{current.manualOnly?"Choose automatic review":"Switch to manual review"}</Button>}
   {modeChoice&&<div className="space-y-2 rounded border p-3">
    <p>{modeChoice.mode==="automatic"?"Allow periodic internal review of verified completed jobs, including previously completed jobs with outstanding review tasks? No invoice will be created or customer contacted. Saving does not activate this mode.":"Switch back to manual review? Saving does not activate the task."}</p>
    <div className="flex flex-wrap gap-2"><Button disabled={locked||JSON.stringify(current)!==JSON.stringify(modeChoice.confirmed)} onClick={()=>void confirmMode()}>Confirm mode</Button><Button variant="outline" disabled={busy} onClick={()=>setModeChoice(null)}>Cancel</Button></div>
   </div>}
  </div>}
  <div className="flex flex-wrap gap-2">
   {action&&!confirmation&&!modeChoice&&<Button disabled={locked} onClick={()=>{if(current){setConfirmation(current);setNotice("");setError("");}}}>{action==="pause"?"Pause review":current?.manualOnly?"Enable manual review":"Enable automatic internal review"}</Button>}
   <Button variant="outline" disabled={locked} onClick={()=>{setConfirmation(null);setModeChoice(null);setError("");setNotice("");void query.refetch();}}>Reload settings</Button>
   <Button variant="outline" asChild><a href="/app/jobs">Review a job</a></Button>
  </div>
  {confirmation&&<div className="space-y-2 rounded border p-3">
   <p>{jobCompletionAction(confirmation)==="pause"?"Pause future reviews? Existing staff tasks remain.":confirmation.manualOnly?"Enable manual reviews? A separate confirmed job review is required to record tasks.":"Enable periodic internal review, including eligible outstanding reviews on previously completed jobs? No invoice or customer message will be created."}</p>
   <div className="flex gap-2"><Button disabled={locked||!current||JSON.stringify(current)!==JSON.stringify(confirmation)} onClick={()=>void confirm()}>Confirm</Button><Button variant="outline" disabled={busy} onClick={()=>setConfirmation(null)}>Cancel</Button></div>
  </div>}
  <JobCompletionHistory companyId={companyId} actorId={actorId}/>
  <p className="text-xs text-muted-foreground">Open a job to inspect its actual completion evidence, review tasks and recorded run. Automatic internal review is opt-in and may take time to process; customer delivery and invoice creation are never enabled here.</p>
 </Card>;
}
