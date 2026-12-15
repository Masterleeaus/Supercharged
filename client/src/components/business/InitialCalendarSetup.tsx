import { useRef, useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import { AuthStorage } from "@/lib/auth-storage";
import { workspaceActorId, checkedWorkspaceAuthorization } from "@/lib/workspace-company-request";

const DAYS = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
type Hours = {day:number; enabled:boolean; start:string; end:string};
type CalendarView = {companyId:string; id:number; name:string; timezone:string};
type Result = {state:"created"|"existing"; calendar:CalendarView|null};
function parseResult(body:unknown,companyId:string):Result {
  const data=(body as {data?:Result}|null)?.data;
  if(!data||!["created","existing"].includes(data.state)||data.calendar===null&&data.state!=="existing")throw new Error("Calendar setup could not be confirmed.");
  if(data.calendar!==null&&(!data.calendar||data.calendar.companyId!==companyId||!Number.isSafeInteger(data.calendar.id)||data.calendar.id<1||typeof data.calendar.name!=="string"||typeof data.calendar.timezone!=="string"))throw new Error("Calendar setup could not be confirmed.");
  return data;
}

export function InitialCalendarSetup({companyId,onReady}:{companyId:string;onReady:(id:number|null)=>void}) {
  const [name,setName]=useState("Business hours");
  const [timezone,setTimezone]=useState(()=>Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC");
  const [hours,setHours]=useState<Hours[]>(()=>DAYS.map((_,i)=>({day:i+1,enabled:i<5,start:"09:00",end:"17:00"})));
  const [buffer,setBuffer]=useState("0");
  const [confirmed,setConfirmed]=useState(false);
  const [error,setError]=useState("");
  const sending=useRef(false);
  const actor=useRef<string|null>(null);
  const mutation=useMutation({
    mutationFn:async(body:{version:number;name:string;timezone:string;hours:{day:number;start:string;end:string}[];bufferMinutes:number})=>{
      const expectedActorId=actor.current;
      if(!expectedActorId)throw new Error("Session unavailable.");
      const res=await apiRequest("POST","/api/desk/business/onboarding/calendar",body,{expectedCompanyId:companyId,expectedActorId});
      const result=parseResult(await res.json(),companyId);
      checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,expectedActorId);
      return result;
    },
    onSuccess:result=>onReady(result.calendar?.id??null),
    onError:()=>setError("Calendar setup could not be confirmed. You can safely retry without overwriting an existing calendar."),
    onSettled:()=>{sending.current=false;},
    retry:false,
  });
  const changed=()=>{setConfirmed(false);setError("");};
  function submit(event:FormEvent){
    event.preventDefault();
    if(sending.current||!confirmed)return;
    try{
      const actorId=workspaceActorId(AuthStorage.getAuthHeader(),companyId);
      if(actor.current&&actor.current!==actorId)throw new Error("Your session changed. Reload the workspace.");
      actor.current=actorId;
      const active=hours.filter(h=>h.enabled);
      if(!name.trim()||!timezone.trim()||!/^\d+$/.test(buffer)||Number(buffer)>240||active.some(h=>!h.start||!h.end||h.start>=h.end))throw new Error("Check the calendar name, timezone, working hours and buffer.");
      sending.current=true;setError("");
      mutation.mutate({version:1,name:name.trim(),timezone:timezone.trim(),hours:active.map(({day,start,end})=>({day,start,end})),bufferMinutes:Number(buffer)});
    }catch(e){setError(e instanceof Error?e.message:"Invalid calendar details");}
  }
  const busy=mutation.isPending;
  return <Card className="space-y-3 p-4 md:p-6">
    <h2 className="text-lg font-semibold">Set up your booking calendar</h2>
    <p className="text-sm text-muted-foreground">Review the suggested weekly hours. Closed days offer no appointments. Your existing calendars are never overwritten.</p>
    <form onSubmit={submit} className="space-y-3">
      <Label className="grid gap-2">Calendar name<Input required maxLength={255} value={name} disabled={busy} onChange={e=>{changed();setName(e.target.value);}}/></Label>
      <Label className="grid gap-2">Timezone<Input required maxLength={64} value={timezone} disabled={busy} onChange={e=>{changed();setTimezone(e.target.value);}}/></Label>
      {hours.map((h,i)=><div key={h.day} className="grid grid-cols-2 gap-2 items-center sm:grid-cols-[9rem_1fr_1fr]">
        <Label className="flex gap-2 items-center col-span-2 sm:col-span-1"><input type="checkbox" checked={h.enabled} disabled={busy} onChange={e=>{changed();setHours(prev=>prev.map(x=>x.day===h.day?{...x,enabled:e.target.checked}:x));}}/>{DAYS[i]}</Label>
        <Input type="time" aria-label={DAYS[i]+" start"} value={h.start} disabled={busy||!h.enabled} required={h.enabled} onChange={e=>{changed();setHours(prev=>prev.map(x=>x.day===h.day?{...x,start:e.target.value}:x));}}/>
        <Input type="time" aria-label={DAYS[i]+" end"} value={h.end} disabled={busy||!h.enabled} required={h.enabled} onChange={e=>{changed();setHours(prev=>prev.map(x=>x.day===h.day?{...x,end:e.target.value}:x));}}/>
      </div>)}
      <Label className="grid gap-2">Minutes between appointments<Input type="number" min={0} max={240} required value={buffer} disabled={busy} onChange={e=>{changed();setBuffer(e.target.value);}}/></Label>
      <Label className="flex items-center gap-2"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>I confirm these working hours.</Label>
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" disabled={busy||!confirmed}>{busy?"Creating calendar…":"Save booking calendar"}</Button>
    </form>
  </Card>;
}
