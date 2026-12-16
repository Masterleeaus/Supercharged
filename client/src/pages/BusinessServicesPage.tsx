import { useEffect, useRef, useState, type FormEvent } from "react";
import { AuthStorage } from "@/lib/auth-storage";
import { checkedWorkspaceAuthorization, workspaceActorId } from "@/lib/workspace-company-request";
import { InitialCalendarSetup } from "@/components/business/InitialCalendarSetup";
import { bookingBase, calendarRows, type Calendar } from "@/lib/business-booking-form";
import { firstSetupStep } from "@/lib/business-onboarding-starter";
import { StarterServiceSuggestions } from "@/components/business/StarterServiceSuggestions";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { scopedRows, canRemoveCustomer } from "@/lib/customer-directory";
import { servicesPath, servicePath, emptyService, serviceFields, servicePayload, rateText, type Service, type ServiceFields } from "@/lib/business-service-form";

type CompanyList = { activeCompanyId: string | null; companies: Array<{ id: string; name: string | null; role: string | null }> };
type Edit = { id: string; version: number } | null;
type Save = { edit: Edit; fields: ServiceFields };
async function read<T>(path: string): Promise<T> { return (await apiRequest("GET", path)).json() as Promise<T>; }
function ErrorNotice({ error }: { error: unknown }) {
  return error ? <p role="alert" className="rounded border border-destructive p-3 text-sm text-destructive">{error instanceof Error ? error.message : "Request failed."}</p> : null;
}
function ServiceForm({ initial, edit, busy, save, cancel }: { initial: ServiceFields; edit: Edit; busy: boolean; save: (input: Save) => void; cancel: () => void }) {
  const [fields, setFields] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const change = <K extends keyof ServiceFields>(key: K, value: ServiceFields[K]) => setFields(prev => ({ ...prev, [key]: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault(); setError(null);
    try { servicePayload(fields, edit?.version); if (!busy) save({ edit, fields }); }
    catch (err) { setError(err instanceof Error ? err.message : "Invalid service"); }
  };
  return <form onSubmit={submit} className="space-y-4">
    <Label className="grid gap-2">Service name<Input className="h-11" required maxLength={200} value={fields.name} onChange={e => change("name",e.target.value)} /></Label>
    <Label className="grid gap-2">Description<Textarea maxLength={5000} value={fields.description} onChange={e => change("description",e.target.value)} /></Label>
    <Label className="grid gap-2">Pricing model<select className="h-11 rounded-md border bg-background px-3" value={fields.pricingMode} onChange={e => change("pricingMode", e.target.value === "hourly" ? "hourly" : "fixed")}><option value="fixed">Fixed price</option><option value="hourly">Hourly rate</option></select></Label>
    <div className="grid gap-4 sm:grid-cols-2">
      <Label className="grid gap-2">Rate (excluding tax)<Input className="h-11" inputMode="decimal" required value={fields.rate} onChange={e => change("rate",e.target.value)} placeholder="85.00" /></Label>
      <Label className="grid gap-2">Currency code<Input className="h-11 uppercase" maxLength={3} required value={fields.currency} onChange={e => change("currency",e.target.value)} placeholder="AUD" /></Label>
    </div>
    <Label className="grid gap-2">Default duration (minutes)<Input className="h-11" type="number" min={5} max={480} step={1} required value={fields.duration} onChange={e => change("duration",e.target.value)} /></Label>
    <Label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={fields.active} onChange={e => change("active",e.target.checked)} />Available for new bookings and quotes</Label>
    <p className="text-sm text-muted-foreground">Existing quote snapshots keep their original price. Inactive services stay in your catalogue history.</p>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save service"}</Button><Button type="button" variant="outline" disabled={busy} onClick={cancel}>Cancel</Button></div>
  </form>;
}
function Catalogue({ companyId, actorId }: { companyId: string; actorId: string }) {
  const client = useQueryClient();
  const [scopeLost,setScopeLost] = useState(false);
  const sending = useRef(false);
  const uncertain = useRef(false);
  const recovering = useRef(false);
  const [uncertainSave,setUncertainSave] = useState(false);
  const [recoveryBusy,setRecoveryBusy] = useState(false);
  const [recoveryError,setRecoveryError] = useState("");
  const checkScope = () => checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);
  const scope = {expectedCompanyId:companyId,expectedActorId:actorId};
  useEffect(()=>{
    const check=()=>{try{checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);}catch{setScopeLost(true);}};
    check();window.addEventListener("storage",check);window.addEventListener("focus",check);
    return()=>{window.removeEventListener("storage",check);window.removeEventListener("focus",check);};
  },[companyId,actorId]);
  async function scopedRead<T>(path:string):Promise<T>{
    checkScope();const data=await (await apiRequest("GET",path,undefined,scope)).json() as T;checkScope();return data;
  }
  const [editing,setEditing] = useState<"new" | Service | null>(null);
  const [starterFields,setStarterFields] = useState<ServiceFields | null>(null);
  const [search,setSearch] = useState("");
  const [includeInactive,setIncludeInactive] = useState(false);
  const key = ["business-services",companyId,actorId] as const;
  const listServices=async(inactive:boolean)=>scopedRows((await scopedRead<{data:Service[]}>(servicesPath+"?includeInactive="+String(inactive))).data,companyId);
  const query = useQuery({ queryKey:[...key,includeInactive], queryFn:()=>listServices(includeInactive),enabled:!scopeLost,retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true });
  const activeServices=useQuery({queryKey:[...key,false],queryFn:()=>listServices(false),enabled:!scopeLost,retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
  const calendars=useQuery({queryKey:["booking-calendars",companyId,actorId],queryFn:async()=>calendarRows((await scopedRead<{data:Calendar[]}>(bookingBase+"/calendars")).data),enabled:!scopeLost,retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
  const step=firstSetupStep(activeServices.isSuccess&&activeServices.isFetchedAfterMount?activeServices.data.filter(s=>s.active).length:null,calendars.isSuccess&&calendars.isFetchedAfterMount?calendars.data.length:null);
  const mutation = useMutation({
    mutationFn: async ({edit,fields}:Save) => {
      checkScope();
      const payload = servicePayload(fields,edit?.version);
      const result = await apiRequest(edit ? "PUT" : "POST",edit ? servicePath(edit.id) : servicesPath,payload,scope);
      const body = await result.json() as {data:Service};
      checkScope();scopedRows([body.data],companyId);
      return body.data;
    },
    onSuccess: async()=>{setEditing(null);setStarterFields(null);await Promise.all([client.invalidateQueries({queryKey:key}),client.invalidateQueries({queryKey:["booking-services",companyId,actorId]})]);},
    onError:()=>{uncertain.current=true;setUncertainSave(true);},
    onSettled:()=>{sending.current=false;},
    retry:false,
  });
  const busy=mutation.isPending||recoveryBusy;
  const writeBlocked=busy||uncertainSave;
  async function recover(){
    if(!uncertain.current||sending.current||recovering.current||scopeLost)return;
    recovering.current=true;setRecoveryBusy(true);setRecoveryError("");
    try{
      const [all,active]=await Promise.all([listServices(true),listServices(false)]);
      checkScope();
      // Keep the failed form locked until fresh canonical reads complete.
      // Never silently replay a create. Show all loaded rows for manual review.
      client.setQueryData([...key,true],all);client.setQueryData([...key,false],active);
      setIncludeInactive(true);setSearch("");setEditing(null);setStarterFields(null);mutation.reset();
      uncertain.current=false;setUncertainSave(false);
    }catch{setRecoveryError("Catalogue reload could not be verified. Saving remains blocked.");}
    finally{recovering.current=false;setRecoveryBusy(false);}
  }
  const save=(input:Save)=>{if(sending.current||recovering.current||uncertain.current||scopeLost)return;try{checkScope();}catch{setScopeLost(true);return;}sending.current=true;mutation.mutate(input);};
  const open=(value:"new"|Service|null)=>{if(sending.current||recovering.current||uncertain.current||scopeLost)return;mutation.reset();setStarterFields(null);setEditing(value);};
  const chooseStarter=(fields:ServiceFields)=>{if(busy || editing!==null||uncertain.current||scopeLost)return;try{checkScope();}catch{setScopeLost(true);return;}mutation.reset();setStarterFields(fields);setEditing("new");};
  const rows=query.isSuccess?query.data.filter(s=>s.name.toLowerCase().includes(search.trim().toLowerCase())):[];
  if(scopeLost)return <p role="alert">Your company or user session changed. Reload Services before continuing.</p>;
  return <div className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-2xl font-semibold">Services</h1><p className="text-muted-foreground">One service catalogue for bookings, quotes and jobs.</p></div><Button disabled={writeBlocked} onClick={()=>open("new")}>Add service</Button></header>
    {step==="checking"&&<Card className="space-y-2 p-4"><p role="status">Checking saved business setup…</p>{(activeServices.isError||calendars.isError)&&<><p role="alert">Setup status could not be verified. No new calendar will be created until your records are checked.</p><Button variant="outline" onClick={()=>{void activeServices.refetch();void calendars.refetch();}}>Retry setup check</Button></>}</Card>}
    {step==="service"&&<Card className="space-y-2 p-4"><h2 className="font-semibold">First business setup · 1 of 2</h2><p className="text-sm">Choose a suggested service or add your own. Review the price and save it before setting up your booking calendar. No AI or external connection is required.</p></Card>}
    {step==="calendar"&&!writeBlocked&&<div className="space-y-3"><Card className="space-y-2 p-4"><h2 className="font-semibold">First business setup · 2 of 2</h2><p className="text-sm">Your service is saved. Confirm your business hours to create your first booking calendar. Existing calendars are preserved.</p></Card><InitialCalendarSetup companyId={companyId} actorId={actorId} onReady={()=>{void calendars.refetch();}}/></div>}
    {step==="ready"&&<Card className="flex flex-wrap items-center justify-between gap-3 p-4"><div><h2 className="font-semibold">Services and calendar ready</h2><p className="text-sm text-muted-foreground">Continue to bookings to select a staff member and check availability.</p></div><a className="underline text-sm font-medium" href="/app/bookings">Open bookings</a></Card>}
    <StarterServiceSuggestions companyId={companyId} actorId={actorId} disabled={writeBlocked || editing!==null || step==="checking"} onChoose={chooseStarter}/>
    <ErrorNotice error={mutation.error}/>
    {uncertainSave&&<div className="space-y-2 rounded border p-3"><p role="alert">The previous save could not be confirmed. Reload the catalogue and check whether the service already exists before adding another one. Only the first 100 rows can be displayed.</p>{recoveryError&&<p role="alert">{recoveryError}</p>}<Button variant="outline" disabled={busy} onClick={()=>void recover()}>{recoveryBusy?"Checking saved services…":"Reload catalogue and discard unsaved changes"}</Button></div>}
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
      <Card className="space-y-4 p-4 md:p-6">
        <Label className="grid gap-2">Search loaded services<Input className="h-11" value={search} onChange={e=>setSearch(e.target.value)} maxLength={200}/></Label>
        <Label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5" checked={includeInactive} onChange={e=>setIncludeInactive(e.target.checked)}/>Include inactive services</Label>
        {query.isLoading && <p role="status">Loading services…</p>}
        <ErrorNotice error={query.error}/>
        {query.isError && <Button variant="outline" onClick={()=>void query.refetch()}>Try again</Button>}
        {query.isSuccess && rows.length===0 && <p className="text-muted-foreground">No matching services.</p>}
        {rows.map(service=><article key={service.id} className="space-y-2 rounded-md border p-4">
          <div className="flex flex-wrap justify-between gap-2"><h2 className="font-semibold break-words">{service.name}</h2><span className="text-sm text-muted-foreground">{service.active?"Active":"Inactive"}</span></div>
          {service.description && <p className="whitespace-pre-wrap break-words text-sm">{service.description}</p>}
          <p className="text-sm font-medium">{service.currency} {rateText(service.rateCents)}{service.pricingMode==="hourly"?" / hour":" fixed"} · {service.durationMinutes} min · excluding tax</p>
          <Button variant="outline" disabled={writeBlocked} onClick={()=>open(service)}>Edit service</Button>
        </article>)}
        {query.isSuccess && query.data.length===100 && <p className="text-xs text-muted-foreground">Showing the first 100 services. Search filters this loaded list.</p>}
      </Card>
      <Card className="space-y-4 p-4 md:p-6">
        <h2 className="text-lg font-semibold">{editing==="new"?"New service":editing?"Edit service":"Service details"}</h2>
        {editing ? <ServiceForm key={editing==="new"?"new":editing.id+":"+editing.version} initial={editing==="new"?(starterFields??emptyService()):serviceFields(editing)} edit={editing==="new"?null:{id:editing.id,version:editing.version}} busy={writeBlocked} save={save} cancel={()=>open(null)}/> : <p className="text-sm text-muted-foreground">Choose a service to edit or add a new one. Deactivate a service rather than deleting its history.</p>}
      </Card>
    </div>
  </div>;
}
export default function BusinessServicesPage() {
  const companies=useQuery({queryKey:["/api/auth/companies"],queryFn:()=>read<CompanyList>("/api/auth/companies"),retry:false,refetchOnMount:"always"});
  if (companies.isPending) return <p role="status">Checking company…</p>;
  if (companies.isError) return <div className="space-y-3"><ErrorNotice error={companies.error}/><Button onClick={()=>void companies.refetch()}>Try again</Button></div>;
  const active=companies.data?.companies.find(c=>c.id===companies.data?.activeCompanyId);
  if (!active || !canRemoveCustomer(active.role)) return <p role="alert">A company owner or administrator is required to manage services.</p>;
  let actorId:string;
  try{actorId=workspaceActorId(AuthStorage.getAuthHeader(),active.id);}catch{return <p role="alert">Your company or user session changed. Reload Services.</p>;}
  return <Catalogue key={active.id+":"+actorId} companyId={active.id} actorId={actorId}/>;
}
