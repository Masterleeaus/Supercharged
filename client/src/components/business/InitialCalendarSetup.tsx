import { useEffect, useRef, useState, type FormEvent } from "react";
import { initialCalendarDefaults, loadCalendarDraft, saveCalendarDraft, clearCalendarDraft, type CalendarDraft } from "@/lib/initial-calendar-draft";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { AuthStorage } from "@/lib/auth-storage";
import { checkedWorkspaceAuthorization } from "@/lib/workspace-company-request";

const DAYS = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
type CalendarView = {companyId:string; id:number; name:string; timezone:string};
type Result = {state:"created"|"existing"; calendar:CalendarView|null};
function parseResult(body:unknown,companyId:string):Result {
  const data=(body as {data?:Result}|null)?.data;
  if(!data||!["created","existing"].includes(data.state)||data.calendar===null&&data.state!=="existing")throw new Error("Calendar setup could not be confirmed.");
  if(data.calendar!==null&&(!data.calendar||data.calendar.companyId!==companyId||!Number.isSafeInteger(data.calendar.id)||data.calendar.id<1||typeof data.calendar.name!=="string"||typeof data.calendar.timezone!=="string"))throw new Error("Calendar setup could not be confirmed.");
  return data;
}

export function InitialCalendarSetup({companyId,actorId,onReady,suggestedDraft,verificationPending=false}:{companyId:string;actorId:string;onReady:(id:number|null)=>void;suggestedDraft?:CalendarDraft;verificationPending?:boolean}) {
  const defaults=()=>initialCalendarDefaults(Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC");
  const [restored]=useState(()=>{
    try{checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);return loadCalendarDraft(window.sessionStorage,companyId,actorId);}
    catch{return null;}
  });
  const [draft,setDraft]=useState<CalendarDraft>(()=>restored??suggestedDraft??defaults());
  const {name,timezone,hours,buffer}=draft;
  const [scopeLost,setScopeLost]=useState(false);
  const [draftSaved,setDraftSaved]=useState(restored!==null);
  const checkScope=()=>checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);
  useEffect(()=>{
    const check=()=>{try{checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);}catch{setScopeLost(true);setConfirmed(false);}};
    check();window.addEventListener("storage",check);window.addEventListener("focus",check);
    return()=>{window.removeEventListener("storage",check);window.removeEventListener("focus",check);};
  },[companyId,actorId]);
  const [confirmed,setConfirmed]=useState(false);
  const [error,setError]=useState("");
  const sending=useRef(false);
  const mutation=useMutation({
    mutationFn:async(body:{version:number;name:string;timezone:string;hours:{day:number;start:string;end:string}[];bufferMinutes:number})=>{
      const expectedActorId=actorId;
      const res=await apiRequest("POST","/api/desk/business/onboarding/calendar",body,{expectedCompanyId:companyId,expectedActorId});
      const result=parseResult(await res.json(),companyId);
      checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,expectedActorId);
      return result;
    },
    onSuccess:result=>{
      try{checkScope();}catch{setScopeLost(true);setConfirmed(false);return;}
      try{clearCalendarDraft(window.sessionStorage,companyId,actorId);}catch{/* storage unavailable */}
      setDraftSaved(false);setConfirmed(false);onReady(result.calendar?.id??null);
    },
    onError:()=>setError("Calendar setup could not be confirmed. You can safely retry without overwriting an existing calendar."),
    onSettled:()=>{sending.current=false;},
    retry:false,
  });
  const change=(next:CalendarDraft)=>{
    try{checkScope();}catch{setScopeLost(true);setConfirmed(false);return;}
    setConfirmed(false);setError("");setDraft(next);
    try{setDraftSaved(saveCalendarDraft(window.sessionStorage,companyId,actorId,next));}catch{setDraftSaved(false);}
  };
  const discard=()=>{
    try{checkScope();}catch{setScopeLost(true);return;}
    try{clearCalendarDraft(window.sessionStorage,companyId,actorId);}catch{/* unavailable storage */}
    setDraft(defaults());setDraftSaved(false);setConfirmed(false);setError("");
  };
  function submit(event:FormEvent){
    event.preventDefault();
    if(sending.current||verificationPending||!confirmed||scopeLost)return;
    try{
      checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);
      const active=hours.filter(h=>h.enabled);
      if(!name.trim()||!timezone.trim()||!/^\d+$/.test(buffer)||Number(buffer)>240||active.some(h=>!h.start||!h.end||h.start>=h.end))throw new Error("Check the calendar name, timezone, working hours and buffer.");
      sending.current=true;setError("");
      mutation.mutate({version:1,name:name.trim(),timezone:timezone.trim(),hours:active.map(({day,start,end})=>({day,start,end})),bufferMinutes:Number(buffer)});
    }catch(e){setError(e instanceof Error?e.message:"Invalid calendar details");}
  }
  const busy=mutation.isPending;
  if(scopeLost)return <p role="alert">Your company or user session changed. Reload before continuing.</p>;
  try{checkScope();}catch{return <p role="alert">Your company or user session changed. Reload before continuing.</p>;}
  return <Card className="space-y-3 p-4 md:p-6">
    <h2 className="text-lg font-semibold">Set up your booking calendar</h2>
    <p className="text-sm text-muted-foreground">Review the suggested weekly hours. Closed days offer no appointments. Your existing calendars are never overwritten.</p>
    {draftSaved&&<div className="flex flex-wrap items-center justify-between gap-2"><p role="status" className="text-sm text-muted-foreground">Unsaved working hours are kept in this browser tab for up to 24 hours. Confirm again before saving.</p><Button type="button" variant="outline" size="sm" disabled={busy} onClick={discard}>Discard draft</Button></div>}
    <form onSubmit={submit} className="space-y-3">
      <Label className="grid gap-2">Calendar name<Input required maxLength={255} value={name} disabled={busy} onChange={e=>change({...draft,name:e.target.value})}/></Label>
      <Label className="grid gap-2">Timezone<Input required maxLength={64} value={timezone} disabled={busy} onChange={e=>change({...draft,timezone:e.target.value})}/></Label>
      {hours.map((h,i)=><div key={h.day} className="grid grid-cols-2 gap-2 items-center sm:grid-cols-[9rem_1fr_1fr]">
        <Label className="flex gap-2 items-center col-span-2 sm:col-span-1"><input type="checkbox" checked={h.enabled} disabled={busy} onChange={e=>change({...draft,hours:hours.map(x=>x.day===h.day?{...x,enabled:e.target.checked}:x)})}/>{DAYS[i]}</Label>
        <Input type="time" aria-label={DAYS[i]+" start"} value={h.start} disabled={busy||!h.enabled} required={h.enabled} onChange={e=>change({...draft,hours:hours.map(x=>x.day===h.day?{...x,start:e.target.value}:x)})}/>
        <Input type="time" aria-label={DAYS[i]+" end"} value={h.end} disabled={busy||!h.enabled} required={h.enabled} onChange={e=>change({...draft,hours:hours.map(x=>x.day===h.day?{...x,end:e.target.value}:x)})}/>
      </div>)}
      <Label className="grid gap-2">Minutes between appointments<Input type="number" min={0} max={240} required value={buffer} disabled={busy} onChange={e=>change({...draft,buffer:e.target.value})}/></Label>
      <Label className="flex items-center gap-2"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>I confirm these working hours.</Label>
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      {verificationPending&&<p role="status">Checking saved setup before you can create a calendar. Your unsaved hours stay visible.</p>}
      <Button type="submit" disabled={busy||verificationPending||!confirmed}>{busy?"Creating calendar…":"Save booking calendar"}</Button>
    </form>
  </Card>;
}
