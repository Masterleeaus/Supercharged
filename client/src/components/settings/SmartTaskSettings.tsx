import { useEffect, useRef, useState } from "react";
import { JobCompletionSettings } from "./JobCompletionSettings";
import { SmartTaskSimulation } from "./SmartTaskSimulation";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, ApiError } from "@/lib/queryClient";
import { AuthStorage } from "@/lib/auth-storage";
import { checkedWorkspaceAuthorization, workspaceActorId } from "@/lib/workspace-company-request";
import { OVERDUE_TASK_PATH, checkedOverdueTask, checkedOverdueChange, nextOverdueAction, overdueChangePayload, type OverdueTaskView, OVERDUE_PREVIEW_PATH, checkedOverduePreview, type OverdueRequestPreview, OVERDUE_HISTORY_PATH, checkedOverdueHistory, overdueRunLabel, OVERDUE_CONFIGURATION_PATH, overdueConfigurationPayload, checkedOverdueConfiguration } from "@/lib/overdue-task-settings";

type CompanyList={activeCompanyId:string|null;companies:Array<{id:string;role:string|null}>};

function message(error:unknown):string{
  if(error instanceof ApiError){
    if(error.status===403)return "Your current company permissions do not allow this change.";
    if(error.status===409)return "Settings changed. Reload and confirm the current settings.";
    if(error.status===503)return "Smart Task settings are unavailable. Check your business calendar and try again.";
  }
  return "Settings could not be verified. Reload before making another change.";
}

function OverdueOutcome({companyId,actorId}:{companyId:string;actorId:string}){
  const [confirmation,setConfirmation]=useState<OverdueTaskView|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [sessionValid,setSessionValid]=useState(true);
  const running=useRef(false);
  const [request,setRequest]=useState("");
  const [preview,setPreview]=useState<OverdueRequestPreview|null>(null);
  const [previewBusy,setPreviewBusy]=useState(false);
  const previewRunning=useRef(false);
  const scope={expectedCompanyId:companyId,expectedActorId:actorId};
  function verifySession(){checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);}
  async function read(){
    verifySession();
    const response=await apiRequest("GET",OVERDUE_TASK_PATH,undefined,scope);
    const payload:unknown=await response.json();
    verifySession();
    return checkedOverdueTask(payload,companyId);
  }
  const query=useQuery({queryKey:["overdue-task-settings",companyId,actorId],queryFn:read,retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
  useEffect(()=>{
    const sync=()=>{
      try{checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);setSessionValid(true);}
      catch{setSessionValid(false);setConfirmation(null);setNotice("");setPreview(null);setRequest("");}
    };
    sync();
    window.addEventListener("storage",sync);window.addEventListener("focus",sync);
    return()=>{window.removeEventListener("storage",sync);window.removeEventListener("focus",sync);};
  },[companyId,actorId]);
  const history=useQuery({queryKey:["overdue-task-history",companyId,actorId],enabled:sessionValid,queryFn:async()=>{
    verifySession();
    const response=await apiRequest("GET",OVERDUE_HISTORY_PATH,undefined,scope);
    const payload:unknown=await response.json();verifySession();
    return checkedOverdueHistory(payload,companyId);
  },retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
  const current=sessionValid&&query.isSuccess?query.data:null;
  const action=current?nextOverdueAction(current):null;
  const locked=busy||previewBusy||query.isFetching||!sessionValid;
  async function previewRequest(){
    if(locked||previewRunning.current||!request.trim())return;
    previewRunning.current=true;setPreviewBusy(true);setPreview(null);setConfirmation(null);setError("");setNotice("");
    try{verifySession();const response=await apiRequest("POST",OVERDUE_PREVIEW_PATH,{text:request},scope);
      const payload:unknown=await response.json();verifySession();setPreview(checkedOverduePreview(payload,companyId));
    }catch(e){setError(message(e));}finally{previewRunning.current=false;setPreviewBusy(false);}
  }
  async function saveConfiguration(){
    if(locked||running.current||preview?.kind!=="custom")return;
    running.current=true;setBusy(true);setError("");setNotice("");
    try{
      const fresh=await read(),body=overdueConfigurationPayload(preview,fresh);
      verifySession();
      const response=await apiRequest("PUT",OVERDUE_CONFIGURATION_PATH,body,scope);
      const payload:unknown=await response.json();verifySession();
      checkedOverdueConfiguration(payload,fresh,preview.minimumCount);
      setNotice("Configuration saved. Enable the check separately when ready.");setPreview(null);setRequest("");
    }catch(e){setError(message(e));setPreview(null);}
    finally{try{await query.refetch();}finally{running.current=false;setBusy(false);}}
  }
  async function confirm(){
    if(!confirmation||locked||running.current)return;
    running.current=true;setBusy(true);setNotice("");setError("");
    try{
      const fresh=await read();
      const body=overdueChangePayload(confirmation,fresh);
      verifySession();
      const response=await apiRequest("PUT",OVERDUE_TASK_PATH,body,scope);
      const payload:unknown=await response.json();
      verifySession();
      const result=checkedOverdueChange(payload,fresh,body);
      setNotice(result.state==="paused"?"Overdue invoice check paused.":"Overdue invoice check scheduled.");
    }catch(e){setError(message(e));}
    finally{
      setConfirmation(null);
      try{await query.refetch();}finally{running.current=false;setBusy(false);}
    }
  }
  return <Card className="space-y-4 p-4 md:p-6" data-testid="overdue-task-settings">
    <div className="space-y-1">
      <h2 className="text-lg font-semibold">Overdue invoice check</h2>
      <p className="text-sm text-muted-foreground">Each morning at 9 am in your business calendar timezone, check overdue invoices and create an internal task for your team when review is needed. No customer messages, payments or AI usage.</p>
    </div>
    {!sessionValid&&<p role="alert">Your company or user session changed. Reload Settings before continuing.</p>}
    {query.isPending&&<p role="status">Checking saved settings…</p>}
    {query.isError&&<p role="alert" className="text-destructive">{message(query.error)}</p>}
    {error&&<p role="alert" className="text-destructive">{error}</p>}
    {notice&&sessionValid&&<p role="status">{notice}</p>}
    {current&&<div className="space-y-2">
      <p className="font-medium">{current.state==="active"?(current.scheduleRegistered?(current.rolloutEnabled?"Scheduled":"Configured — execution disabled"):"Not scheduled — pause before restarting"):current.state==="paused"?"Paused":current.state==="cancelled"?"Cancelled":"Not enabled"}</p>
      {current.scheduleRegistered&&<p className="text-sm">Daily at 9 am · {current.timezone}</p>}
      <p className="text-sm">Create an internal review task when at least {current.minimumCount} overdue {current.minimumCount===1?"invoice is":"invoices are"} found.</p>
      {!current.rolloutEnabled&&<p className="text-sm text-muted-foreground">This automation is not enabled for your business yet. You can still pause a saved schedule.</p>}
    </div>}
    <div className="flex flex-wrap gap-2">
      {action&&!confirmation&&<Button disabled={locked} onClick={()=>{if(current){setConfirmation(current);setError("");setNotice("");}}}>{action==="pause"?"Pause check":"Enable check"}</Button>}
      <Button variant="outline" disabled={locked} onClick={()=>{setConfirmation(null);setNotice("");setError("");void query.refetch();}}>Reload settings</Button>
    </div>
    {confirmation&&sessionValid&&<div className="space-y-3 rounded-md border p-3">
      <p className="font-medium">{nextOverdueAction(confirmation)==="pause"?"Pause the daily check?":"Enable the daily check?"}</p>
      <p className="text-sm text-muted-foreground">{nextOverdueAction(confirmation)==="pause"?"Future scheduled checks will stop. Existing staff tasks remain available.":"The server will use your existing business calendar timezone. It will only create internal review tasks; it will never contact customers."}</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={locked||!current||JSON.stringify(current)!==JSON.stringify(confirmation)} onClick={()=>void confirm()}>{busy?"Saving…":"Confirm"}</Button>
        <Button variant="outline" disabled={busy} onClick={()=>setConfirmation(null)}>Cancel</Button>
      </div>
      {current&&JSON.stringify(current)!==JSON.stringify(confirmation)&&<p role="alert">Settings changed. Cancel and review the new settings.</p>}
    </div>}
    {sessionValid&&<div className="space-y-2 border-t pt-4" data-testid="overdue-task-history">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">Recent runs</h3>
        <Button type="button" variant="outline" size="sm" disabled={history.isFetching} onClick={()=>void history.refetch()}>Refresh history</Button></div>
      <p className="text-xs text-muted-foreground">Last 20 recorded checkpoints, newest update first. A completed run does not mean a customer was contacted.</p>
      {history.isPending&&<p role="status">Checking recorded runs…</p>}
      {history.isError&&<p role="alert">History unavailable. This does not prevent pausing the task.</p>}
      {history.isSuccess&&history.isFetchedAfterMount&&history.data.length===0&&<p className="text-sm">No runs recorded.</p>}
      {history.isSuccess&&history.isFetchedAfterMount&&history.data.map(run=><div key={run.runRef} className="space-y-1 rounded-md border p-3 text-sm">
        <p className="font-medium">{overdueRunLabel[run.phase]}</p><p>Updated <time dateTime={run.updatedAt}>{new Date(run.updatedAt).toLocaleString()}</time></p>
        <p className="text-xs text-muted-foreground">Task version {run.version}</p>
        {run.phase==="uncertain"&&<p>Check existing internal staff tasks before taking further action. No automatic replay is offered.</p>}
      </div>)}
    </div>}
    <SmartTaskSimulation companyId={companyId} actorId={actorId} revision={current?.revision??null} disabled={locked||!current}/>
    <div className="space-y-3 border-t pt-4">
      <form className="space-y-2" onSubmit={e=>{e.preventDefault();void previewRequest();}}>
        <Label htmlFor="smart-task-request">Anything else you want to happen?</Label>
        <Input id="smart-task-request" maxLength={256} value={request} disabled={locked} placeholder="Only review when at least 5 overdue invoices" onChange={e=>{setRequest(e.target.value);setPreview(null);setConfirmation(null);}}/>
        <Button type="submit" variant="outline" disabled={locked||!request.trim()}>{previewBusy?"Checking…":"Preview request"}</Button>
      </form>
      {preview?.kind==="unsupported"&&<p role="status" className="text-sm">This request is not supported by the connected settings yet. Nothing has changed. Try asking for a minimum number of overdue invoices; other custom actions are not connected.</p>}
      {preview?.kind==="custom"&&sessionValid&&<div className="space-y-2 rounded-md border p-3">
        <p className="font-medium">Proposed condition</p>
        <p className="text-sm">Only create an internal review task if at least {preview.minimumCount} overdue {preview.minimumCount===1?"invoice is":"invoices are"} found. The daily schedule and existing actions do not change.</p>
        <p className="text-xs text-muted-foreground">{preview.source==="model"?"AI interpreted your request. Verify the number before saving.":"Matched without AI."} Saving never activates the task or contacts customers.</p>
        {preview.settings.state==="active"?<p role="alert">Pause the check first, then preview your request again.</p>:preview.settings.state==="cancelled"?<p role="alert">This task is cancelled.</p>:<Button disabled={locked||!current||JSON.stringify(current)!==JSON.stringify(preview.settings)} onClick={()=>void saveConfiguration()}>Confirm and save condition</Button>}
        <Button variant="outline" disabled={locked} onClick={()=>setPreview(null)}>Discard preview</Button>
      </div>}
      {preview?.kind==="matched"&&sessionValid&&<div className="space-y-2 rounded-md border p-3" data-testid="smart-task-request-preview">
        <p className="font-medium">Overdue invoice check · preview only</p>
        <p className="text-sm">{preview.objective}</p>
        <ul className="list-disc space-y-1 pl-5 text-sm">{preview.steps.map((step,i)=><li key={i}>{step.description}{step.approvalRequired?" Approval required.":""}</li>)}</ul>
        <p className="text-sm text-muted-foreground">No model call or task change was made. Review the current settings above to enable or pause this outcome.</p>
        {!preview.settings.rolloutEnabled&&<p className="text-sm">Activation is not available for this business yet.</p>}
      </div>}
    </div>
  </Card>;
}

export function SmartTaskSettings(){
  const companies=useQuery({queryKey:["/api/auth/companies"],queryFn:async()=>{
    const response=await apiRequest("GET","/api/auth/companies");
    return response.json() as Promise<CompanyList>;
  },retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
  if(companies.isPending||companies.isFetching)return <p role="status">Checking company access…</p>;
  if(companies.isError)return <div className="space-y-3"><p role="alert">Company access unavailable.</p><Button onClick={()=>void companies.refetch()}>Try again</Button></div>;
  const active=companies.data?.companies.find(c=>c.id===companies.data?.activeCompanyId);
  if(!active||!["owner","admin"].includes(active.role??""))return <p role="alert">A company owner or administrator is required to manage Smart Tasks.</p>;
  let actorId:string;
  try{actorId=workspaceActorId(AuthStorage.getAuthHeader(),active.id);}catch{return <p role="alert">Your session changed. Reload Settings.</p>;}
  return <section className="space-y-4"><div><h1 className="text-xl font-semibold">Smart Tasks</h1><p className="text-sm text-muted-foreground">Choose business outcomes and review exactly what each automation will do before enabling it.</p></div><JobCompletionSettings key={"completion:"+active.id+":"+actorId} companyId={active.id} actorId={actorId}/><OverdueOutcome key={active.id+":"+actorId} companyId={active.id} actorId={actorId}/></section>;
}
