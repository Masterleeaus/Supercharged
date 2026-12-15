import { useState, type FormEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { customerPath, scopedRows, canRemoveCustomer, type CustomerDetail } from "@/lib/customer-directory";
import { quoteMoney } from "@/lib/business-quote-form";
import { jobsPath, jobPath, visitPath, staffSearchPath, eligibleStaff, selectedStaffAssignment, visitInterval, visitStatusPayload, jobVisitPagePath, validatedJobVisitPage, visitActions, jobClosed, type Job, type Visit, type JobStatus, type VisitStatus, type Staff } from "@/lib/business-job-form";

type CompanyList = { activeCompanyId: string | null; companies: Array<{ id: string; name: string | null; role: string | null }> };
type Operation = { method: "POST"|"PATCH"; path: string; body: unknown; visitCreation?: boolean };
const labels: Record<string,string> = { scheduled:"Mark scheduled", arrived:"Record arrival", in_progress:"Start work", completed:"Complete", cancelled:"Cancel", draft:"Draft" };
async function read<T>(path:string):Promise<T>{return (await apiRequest("GET",path)).json() as Promise<T>;}
function ErrorNotice({error}:{error:unknown}){return error?<p role="alert" className="rounded border border-destructive p-3 text-sm text-destructive">{error instanceof Error?error.message:"Request failed."}</p>:null;}
const localTime=(value:string|null)=>value?new Date(value).toLocaleString():"—";
function VisitEditor({job,visit,busy,perform}:{job:Job;visit:Visit;busy:boolean;perform:(op:Operation)=>void}){
  const [userId,setUserId]=useState(visit.assignedUserId??"");
  const [search,setSearch]=useState("");
  const [offset,setOffset]=useState(0);
  const staff=useQuery({
    queryKey:["business-staff",job.companyId,search.trim(),offset],
    queryFn:async()=>eligibleStaff((await read<{data:Staff[]}>(staffSearchPath(search,offset))).data,job.companyId),
    staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true,retry:false
  });
  const staffRows=staff.isSuccess?staff.data:[];
  const selected=staffRows.find(s=>s.id===userId);
  const assigned=staffRows.find(s=>s.id===visit.assignedUserId);
  const changeSearch=(value:string)=>{setSearch(value);setOffset(0);setUserId("");};
  const changePage=(value:number)=>{setOffset(value);setUserId("");};
  const [note,setNote]=useState("");
  const [confirm,setConfirm]=useState<Exclude<VisitStatus,"scheduled">|null>(null);
  const [error,setError]=useState<Error|null>(null);
  const run=(work:()=>Operation)=>{setError(null);try{if(!busy)perform(work());}catch(e){setError(e instanceof Error?e:new Error("Invalid request"));}};
  return <article className="space-y-3 rounded border p-4">
    <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">{localTime(visit.scheduledStart)} – {localTime(visit.scheduledEnd)}</h3><span>{visit.status.replaceAll("_"," ")}</span></div>
    <p className="text-sm break-all">Assigned staff: {assigned?(assigned.name||assigned.id):visit.assignedUserId?"Assigned — not in current staff results":"Unassigned"}</p>
    {visit.arrivedAt&&<p className="text-sm">Arrival: {localTime(visit.arrivedAt)}</p>}
    {visit.completedAt&&<p className="text-sm">Completed: {localTime(visit.completedAt)}</p>}
    {visit.techNotes&&<p className="whitespace-pre-wrap break-words rounded bg-muted p-3 text-sm">{visit.techNotes}</p>}
    {!jobClosed(job.status)&&visit.status==="scheduled"&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();if(!staff.isSuccess||staff.isFetching)return;run(()=>({method:"PATCH",path:visitPath(job.id,visit.id,"assignment"),body:selectedStaffAssignment(staffRows,userId)}));}}>
      <Label className="grid gap-2">Find staff<Input value={search} onChange={e=>changeSearch(e.target.value)} className="h-11" maxLength={100} placeholder="Search by name" disabled={busy}/></Label>
      {staff.isFetching&&<p role="status" className="text-sm">Checking eligible staff…</p>}
      <ErrorNotice error={staff.error}/>
      {staff.isError&&<Button type="button" variant="outline" onClick={()=>void staff.refetch()} disabled={busy}>Refresh staff</Button>}
      <Label className="grid gap-2">Staff member<select className="h-11 rounded border bg-background px-3" value={selected?.id??""} disabled={busy||staff.isFetching||!staff.isSuccess} onChange={e=>setUserId(e.target.value)}>
        <option value="">Select active staff</option>
        {staffRows.map(s=><option key={s.id} value={s.id}>{s.name||"Staff "+s.id.slice(0,8)} · {s.role}</option>)}
      </select></Label>
      {staff.isSuccess&&staffRows.length===0&&<p className="text-sm text-muted-foreground">No matching active staff on this page.</p>}
      <div className="flex flex-wrap gap-2">
        {offset>0&&<Button type="button" variant="outline" disabled={busy||staff.isFetching} onClick={()=>changePage(offset-100)}>Previous staff</Button>}
        {staffRows.length===100&&offset<100000&&<Button type="button" variant="outline" disabled={busy||staff.isFetching} onClick={()=>changePage(offset+100)}>More staff</Button>}
        <Button type="submit" variant="outline" disabled={busy||staff.isFetching||!selected||!staff.isSuccess}>Assign staff</Button>
      </div>
      <p className="text-xs text-muted-foreground">Only active company members are shown. The server rechecks eligibility before assigning.</p>
    </form>}
    {job.status==="draft"&&visit.status==="scheduled"&&<p className="text-xs text-muted-foreground">Mark the job scheduled before recording arrival.</p>}
    {job.status==="scheduled"&&visit.status==="in_progress"&&<p className="text-xs text-muted-foreground">Start the parent job before completing the visit.</p>}
    {confirm?<form className="space-y-3 border-t pt-3" onSubmit={e=>{e.preventDefault();run(()=>({method:"PATCH",path:visitPath(job.id,visit.id,"status"),body:visitStatusPayload(confirm,note)}));}}>
      <p className="text-sm">Confirm: {labels[confirm]} this visit.</p>
      {confirm==="completed"&&<Label className="grid gap-2">Completion evidence / work performed<Textarea value={note} onChange={e=>setNote(e.target.value)} maxLength={4000} required rows={4}/></Label>}
      <div className="flex gap-2"><Button type="submit" disabled={busy||(confirm==="completed"&&!note.trim())}>Confirm</Button><Button type="button" variant="outline" disabled={busy} onClick={()=>setConfirm(null)}>Back</Button></div>
    </form>:<div className="flex flex-wrap gap-2">{visitActions(job.status,visit).map(s=><Button key={s} variant="outline" disabled={busy} onClick={()=>setConfirm(s)}>{labels[s]}</Button>)}</div>}
    <ErrorNotice error={error}/>
  </article>;
}
function JobDetails({job,busy,perform,uncertain,acknowledge}:{job:Job;busy:boolean;perform:(op:Operation)=>void;uncertain:boolean;acknowledge:()=>void}){
  const [start,setStart]=useState("");
  const [end,setEnd]=useState("");
  const [error,setError]=useState<Error|null>(null);
  const [confirm,setConfirm]=useState<Exclude<JobStatus,"draft">|null>(null);
  const [offset,setOffset]=useState(0);
  const visits=useQuery({queryKey:["business-visits",job.companyId,job.id,offset],queryFn:async()=>{
    const response=await apiRequest("GET",jobVisitPagePath(job.id,offset),undefined,{expectedCompanyId:job.companyId});
    return validatedJobVisitPage((await response.json()).data,job.companyId,job.id,offset);
  },staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true,retry:false});
  const customer=useQuery({queryKey:["job-customer",job.companyId,job.clientId],queryFn:async()=>{
    const row=scopedRows([(await read<{data:CustomerDetail}>(customerPath(job.clientId))).data],job.companyId)[0];
    if(row.id!==job.clientId||scopedRows(row.properties,job.companyId).some(p=>p.clientId!==job.clientId))throw new Error("Customer changed.");
    return row;
  },retry:false});
  const page=visits.isSuccess?visits.data:null;
  const rows=page?.rows??[];
  const actions=page&&page.jobStatus===job.status&&!visits.isFetching?page.actions:[];
  const property=customer.data?.properties.find(p=>p.id===job.propertyId);
  const schedule=(e:FormEvent)=>{e.preventDefault();setError(null);try{if(!busy&&!uncertain)perform({method:"POST",path:jobPath(job.id,"visits"),body:visitInterval(start,end),visitCreation:true});}catch(e){setError(e instanceof Error?e:new Error("Invalid schedule"));}};
  return <div className="space-y-5">
    <Card className="space-y-3 p-4 md:p-6">
      <h2 className="text-lg font-semibold break-words">{job.title}</h2><p className="capitalize">{job.status.replaceAll("_"," ")}</p>
      <p className="text-sm">{customer.data?.name??"Customer "+job.clientId}</p>{property&&<p className="text-sm">{property.address}</p>}<ErrorNotice error={customer.error}/>
      <p>{quoteMoney(job.totalCents,job.currency)}</p>
      {job.completedAt&&<p className="text-sm">Completed: {localTime(job.completedAt)}</p>}
      {visits.isSuccess && (job.status==="draft"||job.status==="scheduled") && rows.some(v=>["arrived","in_progress","completed"].includes(v.status)&&v.assignedUserId) && <p role="status" className="text-sm text-muted-foreground">Recorded visit activity exists. Advance the job through its available status actions to reconcile it without changing visit history.</p>}
      {confirm?<div className="space-y-2 rounded border p-3"><p>Confirm: {labels[confirm]} this job. The server validates all visits and required evidence.</p><div className="flex gap-2"><Button disabled={busy||uncertain||!actions.includes(confirm)} onClick={()=>{perform({method:"PATCH",path:jobPath(job.id,"status"),body:{status:confirm}});setConfirm(null);}}>Confirm</Button><Button variant="outline" disabled={busy} onClick={()=>setConfirm(null)}>Back</Button></div></div>:<div className="flex flex-wrap gap-2">{actions.map(status=><Button key={status} variant="outline" disabled={busy||uncertain} onClick={()=>setConfirm(status)}>{labels[status]}</Button>)}</div>}
    </Card>
    <Card className="space-y-4 p-4 md:p-6">
      <h2 className="text-lg font-semibold">Scheduled visits and evidence</h2>
      {visits.isLoading&&<p role="status">Loading visits…</p>}<ErrorNotice error={visits.error}/>{visits.isError&&<Button variant="outline" onClick={()=>void visits.refetch()}>Try again</Button>}
      {visits.isSuccess&&rows.length===0&&<p className="text-sm text-muted-foreground">No visits recorded.</p>}
      {rows.map(v=><VisitEditor key={v.id+":"+v.status+":"+v.assignedUserId} job={job} visit={v} busy={busy||uncertain||visits.isFetching||page?.jobStatus!==job.status} perform={perform}/>)}
      {page&&<div className="flex flex-wrap items-center gap-2">
        <p className="text-sm text-muted-foreground">{page.total===0?"0 visits":rows.length===0?"No visits on this page":(offset+1)+"–"+(offset+rows.length)+" of "+page.total+" visits"}.</p>
        {offset>0&&<Button variant="outline" disabled={busy||visits.isFetching} onClick={()=>{setConfirm(null);setOffset(Math.max(0,offset-100));}}>Previous visits</Button>}
        {offset+rows.length<page.total&&offset<100000&&<Button variant="outline" disabled={busy||visits.isFetching} onClick={()=>{setConfirm(null);setOffset(offset+100);}}>More visits</Button>}
      </div>}
      {page&&page.jobStatus!==job.status&&<p role="status" className="text-sm">Job status changed. Refresh the workspace before making changes.</p>}
      {!jobClosed(job.status)&&<form onSubmit={schedule} className="space-y-3 border-t pt-4">
        <h3 className="font-semibold">Add a visit</h3><p className="text-xs text-muted-foreground">Times use your device's local timezone. Check staff and calendar availability before adding a visit; this form does not reserve a booking slot.</p>
        <Label className="grid gap-2">Start<Input type="datetime-local" value={start} onChange={e=>setStart(e.target.value)} required className="h-11"/></Label>
        <Label className="grid gap-2">End<Input type="datetime-local" value={end} onChange={e=>setEnd(e.target.value)} required className="h-11"/></Label>
        <ErrorNotice error={error}/>
        {uncertain?<div className="space-y-2"><p role="alert">Visit creation could not be confirmed. Check the refreshed visit list before attempting another creation.</p><Button type="button" variant="outline" disabled={busy} onClick={async()=>{const result=await visits.refetch();if(result.isSuccess&&window.confirm("I checked the visit list and am ready to continue."))acknowledge();}}>Refresh and reconcile</Button></div>:<Button type="submit" disabled={busy||!page||page.jobStatus!==job.status||visits.isFetching}>Add visit</Button>}
      </form>}
    </Card>
  </div>;
}
function Workspace({companyId}:{companyId:string}){
  const client=useQueryClient();
  const key=["business-jobs",companyId] as const;
  const [selected,setSelected]=useState<string|null>(null);
  const [filter,setFilter]=useState("all");
  const [uncertain,setUncertain]=useState(false);
  const list=useQuery({queryKey:key,queryFn:async()=>scopedRows((await read<{data:Job[]}>(jobsPath)).data,companyId),retry:false});
  const refresh=()=>Promise.all([client.invalidateQueries({queryKey:key}),client.invalidateQueries({queryKey:["business-visits",companyId]}),client.invalidateQueries({queryKey:["business-quotes",companyId]})]);
  const mutation=useMutation({mutationFn:async(op:Operation)=>{const body=await(await apiRequest(op.method,op.path,op.body,{expectedCompanyId:companyId})).json() as {data:Job|Visit};scopedRows([body.data],companyId);},onSuccess:async()=>{await refresh();},onError:async(_error,op)=>{if(op.visitCreation)setUncertain(true);await refresh();},retry:false});
  const rows=list.isSuccess?list.data.filter(j=>filter==="all"||j.status===filter):[];
  const job=list.isSuccess?list.data.find(j=>j.id===selected):undefined;
  return <div className="space-y-5"><header><h1 className="text-2xl font-semibold">Jobs</h1><p className="text-muted-foreground">Manage approved quote jobs, field visits, staff and completion evidence.</p></header><ErrorNotice error={mutation.error}/>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(16rem,1fr)_minmax(0,2fr)]">
      <Card className="space-y-3 p-4 md:p-6"><h2 className="text-lg font-semibold">Work orders</h2>
        <Label className="grid gap-2">Status<select className="h-11 rounded border bg-background px-3" value={filter} onChange={e=>setFilter(e.target.value)}>{["all","draft","scheduled","in_progress","completed","cancelled"].map(s=><option key={s} value={s}>{s.replaceAll("_"," ")}</option>)}</select></Label>
        {list.isLoading&&<p role="status">Loading jobs…</p>}<ErrorNotice error={list.error}/>{list.isError&&<Button variant="outline" onClick={()=>void list.refetch()}>Try again</Button>}
        {list.isSuccess&&rows.length===0&&<p className="text-sm text-muted-foreground">No matching jobs. Convert an approved quote to create a work order.</p>}
        {rows.map(j=><button type="button" key={j.id} disabled={mutation.isPending||uncertain} aria-pressed={selected===j.id} onClick={()=>{mutation.reset();setSelected(j.id);}} className="block w-full rounded border p-3 text-left hover:bg-muted"><span className="block font-medium break-words">{j.title}</span><span className="text-sm">{j.status.replaceAll("_"," ")} · {quoteMoney(j.totalCents,j.currency)}</span></button>)}
        {list.isSuccess&&list.data.length===100&&<p className="text-xs text-muted-foreground">Showing the 100 most recently updated jobs.</p>}
      </Card>
      {job?<JobDetails key={job.id} job={job} busy={mutation.isPending} uncertain={uncertain} acknowledge={()=>{setUncertain(false);mutation.reset();}} perform={op=>mutation.mutate(op)}/>:<Card className="p-6"><p>Select a job to manage visits and completion.</p></Card>}
    </div></div>;
}
export default function BusinessJobsPage(){
  const companies=useQuery({queryKey:["/api/auth/companies"],queryFn:()=>read<CompanyList>("/api/auth/companies"),retry:false,refetchOnMount:"always"});
  if(companies.isPending)return <p role="status">Checking company…</p>;
  if(companies.isError)return <div className="space-y-3"><ErrorNotice error={companies.error}/><Button onClick={()=>void companies.refetch()}>Try again</Button></div>;
  const active=companies.data?.companies.find(c=>c.id===companies.data?.activeCompanyId);
  if(!active||!canRemoveCustomer(active.role))return <p role="alert">A company owner or administrator is required to manage jobs.</p>;
  return <Workspace key={active.id} companyId={active.id}/>;
}
