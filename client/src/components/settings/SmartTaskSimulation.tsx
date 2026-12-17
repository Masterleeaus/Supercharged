import {useEffect,useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {apiRequest} from "@/lib/queryClient";
import {AuthStorage} from "@/lib/auth-storage";
import {checkedWorkspaceAuthorization} from "@/lib/workspace-company-request";
import {simulationPath,jobCompletionHistoryPath,checkedSimulation,checkedJobCompletionHistory,type Simulation} from "@/lib/smart-task-observability";
import {overdueRunLabel} from "@/lib/overdue-task-settings";

type Scope={companyId:string;actorId:string};
async function read(path:string,{companyId,actorId}:Scope){
 checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);
 const payload:unknown=await(await apiRequest("GET",path,undefined,{expectedCompanyId:companyId,expectedActorId:actorId})).json();
 checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);
 return payload;
}
function valid({companyId,actorId}:Scope){try{checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);return true;}catch{return false;}}
export function SmartTaskSimulation({companyId,actorId,revision,disabled}:Scope&{revision:number|null;disabled:boolean}){
 const [result,setResult]=useState<Simulation|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const request=useRef(0),running=useRef(false);
 useEffect(()=>{request.current++;setResult(null);setError("");},[companyId,actorId,revision]);
 async function simulate(){
  if(disabled||running.current||!valid({companyId,actorId}))return;
  running.current=true;setBusy(true);setResult(null);setError("");
  const id=++request.current;
  try{
   const data=checkedSimulation(await read(simulationPath,{companyId,actorId}),companyId,revision);
   if(id===request.current&&valid({companyId,actorId}))setResult(data);
  }catch{if(id===request.current)setError("Simulation could not be verified. Reload settings and try again.");}
  finally{running.current=false;setBusy(false);}
 }
 if(!valid({companyId,actorId}))return null;
 return <section className="space-y-2 border-t pt-4">
  <h3 className="font-medium">Test the current check</h3>
  <p className="text-sm text-muted-foreground">Read current overdue invoices and today's recorded review receipt. This preview never creates a task or runs a model.</p>
  <Button type="button" variant="outline" disabled={disabled||busy} onClick={()=>void simulate()}>{busy?"Checking records…":"Run read-only simulation"}</Button>
  {error&&<p role="alert">{error}</p>}
  {result&&result.revision===revision&&<div role="status" className="rounded border p-3 text-sm space-y-1">
   <p>Current overdue invoices: {result.overdueCount}. Minimum required: {result.minimumCount}.</p>
   <p>{result.projection==="below_threshold"?"The condition is not met.":result.projection==="existing_review"?"An internal review already exists for today's receipt window.":"An internal review would be needed if an authorized run occurred now."}</p>
   <p className="text-xs text-muted-foreground">Read-only snapshot, not a scheduled run or guarantee of activation. No records changed.</p>
  </div>}
 </section>;
}
export function JobCompletionHistory({companyId,actorId}:Scope){
 const query=useQuery({queryKey:["job-completion-history",companyId,actorId],queryFn:async()=>checkedJobCompletionHistory(await read(jobCompletionHistoryPath,{companyId,actorId}),companyId),retry:false,staleTime:0,gcTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
 if(!valid({companyId,actorId}))return null;
 return <section className="space-y-2 border-t pt-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-medium">Recent Job Completion runs</h3><Button type="button" variant="outline" size="sm" disabled={query.isFetching} onClick={()=>void query.refetch()}>Refresh history</Button></div>
  {query.isError&&<p role="alert">Run history unavailable. Settings remain usable.</p>}
  {query.isFetching&&<p role="status">Checking recorded runs…</p>}
  {!query.isFetching&&query.isSuccess&&query.isFetchedAfterMount&&query.data.length===0&&<p className="text-sm">No recorded runs.</p>}
  {!query.isFetching&&query.isSuccess&&query.isFetchedAfterMount&&query.data.map(row=><div key={row.runRef} className="rounded border p-3 text-sm"><p>{overdueRunLabel[row.phase]}</p><p>Updated <time dateTime={row.updatedAt}>{new Date(row.updatedAt).toLocaleString()}</time></p><p className="text-xs text-muted-foreground">Version {row.version}</p></div>)}
  <p className="text-xs text-muted-foreground">Last 20 durable checkpoints. Review individual jobs for evidence; no retry or invoice action is offered here.</p>
 </section>;
}
