import {useEffect,useRef,useState} from "react";
import { JobCompletionHistory } from "./SmartTaskSimulation";
import {useQuery} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Card} from "@/components/ui/card";
import {apiRequest} from "@/lib/queryClient";
import {AuthStorage} from "@/lib/auth-storage";
import {checkedWorkspaceAuthorization} from "@/lib/workspace-company-request";
import {JOB_COMPLETION_SETTINGS_PATH,checkedJobCompletionSettings,jobCompletionAction,jobCompletionChange,checkedJobCompletionChange,type JobCompletionSettingsView} from "@/lib/job-completion-settings";
export function JobCompletionSettings({companyId,actorId}:{companyId:string;actorId:string}){
 const scope={expectedCompanyId:companyId,expectedActorId:actorId};
 const [confirmation,setConfirmation]=useState<JobCompletionSettingsView|null>(null);
 const [busy,setBusy]=useState(false),[lost,setLost]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const running=useRef(false);
 function verify(){checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);}
 async function read(){verify();const payload:unknown=await (await apiRequest("GET",JOB_COMPLETION_SETTINGS_PATH,undefined,scope)).json();verify();return checkedJobCompletionSettings(payload,companyId);}
 const query=useQuery({queryKey:["job-completion-settings",companyId,actorId],queryFn:read,enabled:!lost,retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
 useEffect(()=>{
  const check=()=>{try{checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);}catch{setLost(true);setConfirmation(null);setNotice("");}};
  check();window.addEventListener("storage",check);window.addEventListener("focus",check);
  return()=>{window.removeEventListener("storage",check);window.removeEventListener("focus",check);};
 },[companyId,actorId]);
 const current=query.isSuccess&&query.isFetchedAfterMount?query.data:null,action=current?jobCompletionAction(current):null;
 const locked=busy||query.isFetching||lost;
 async function confirm(){
  if(!confirmation||locked||running.current)return;
  running.current=true;setBusy(true);setError("");setNotice("");
  try{
   const fresh=await read(),change=jobCompletionChange(confirmation,fresh);
   verify();const payload:unknown=await (await apiRequest("PUT",JOB_COMPLETION_SETTINGS_PATH,change,scope)).json();
   verify();const result=checkedJobCompletionChange(payload,fresh,change);
   setNotice(result.state==="active"?"Manual Job Completion enabled. No job was processed.":"Manual Job Completion paused.");
  }catch{setError("Settings changed or the save could not be verified. Reload before confirming another change.");}
  finally{setConfirmation(null);try{await query.refetch();}finally{running.current=false;setBusy(false);}}
 }
 if(lost)return <p role="alert">Your company or user session changed. Reload Settings.</p>;
 try{verify();}catch{return <p role="alert">Your company or user session changed. Reload Settings.</p>;}
 return <Card className="space-y-3 p-4 md:p-6" data-testid="job-completion-settings">
  <h2 className="text-lg font-semibold">Job Completion</h2>
  <p className="text-sm text-muted-foreground">Review recorded completion evidence and invoice readiness, then create eligible internal review tasks from a selected job. Manual only; no automatic invoice, customer contact or AI usage.</p>
  {query.isPending&&<p role="status">Checking saved settings…</p>}
  {query.isError&&<p role="alert">Job Completion settings unavailable.</p>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {current&&<p className="font-medium">{current.state==="active"?"Manual review enabled":current.state==="paused"?"Paused":current.state==="cancelled"?"Cancelled":"Not enabled"}</p>}
  <div className="flex flex-wrap gap-2">
   {action&&!confirmation&&<Button disabled={locked} onClick={()=>{if(current){setConfirmation(current);setNotice("");setError("");}}}>{action==="pause"?"Pause manual review":"Enable manual review"}</Button>}
   <Button variant="outline" disabled={locked} onClick={()=>{setConfirmation(null);setError("");setNotice("");void query.refetch();}}>Reload settings</Button>
   <Button variant="outline" asChild><a href="/app/jobs">Review a job</a></Button>
  </div>
  {confirmation&&<div className="space-y-2 rounded border p-3">
   <p>{jobCompletionAction(confirmation)==="pause"?"Pause future manual reviews? Existing staff tasks remain.":"Enable manual reviews? A separate confirmed job review is required to record any tasks."}</p>
   <div className="flex gap-2"><Button disabled={locked||!current||JSON.stringify(current)!==JSON.stringify(confirmation)} onClick={()=>void confirm()}>Confirm</Button><Button variant="outline" disabled={busy} onClick={()=>setConfirmation(null)}>Cancel</Button></div>
  </div>}
  <JobCompletionHistory companyId={companyId} actorId={actorId}/>
  <p className="text-xs text-muted-foreground">Open a job to inspect its actual completion evidence, review tasks and recorded run. Automatic job triggers and customer delivery are not enabled by this setting.</p>
 </Card>;
}
