import {useEffect,useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Button} from "@/components/ui/button";
import {Card} from "@/components/ui/card";
import {apiRequest} from "@/lib/queryClient";
import {AuthStorage} from "@/lib/auth-storage";
import {checkedWorkspaceAuthorization} from "@/lib/workspace-company-request";
import {BOOKING_REMINDER_PATH,checkedBookingReminder,bookingReminderAction,bookingReminderChange,checkedBookingReminderChange,leadTimeLabel,type BookingReminderView} from "@/lib/booking-reminder-settings";
export function BookingReminderSettings({companyId,actorId}:{companyId:string;actorId:string}){
 const scope={expectedCompanyId:companyId,expectedActorId:actorId};
 const [confirmation,setConfirmation]=useState<BookingReminderView|null>(null);
 const [busy,setBusy]=useState(false),[lost,setLost]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const running=useRef(false);
 function verify(){checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);}
 async function read(){verify();const payload:unknown=await (await apiRequest("GET",BOOKING_REMINDER_PATH,undefined,scope)).json();verify();return checkedBookingReminder(payload,companyId);}
 const query=useQuery({queryKey:["booking-reminder-settings",companyId,actorId],queryFn:read,enabled:!lost,retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
 useEffect(()=>{
  const check=()=>{try{checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);}catch{setLost(true);setConfirmation(null);setNotice("");}};
  check();window.addEventListener("storage",check);window.addEventListener("focus",check);
  return()=>{window.removeEventListener("storage",check);window.removeEventListener("focus",check);};
 },[companyId,actorId]);
 const current=query.isSuccess&&query.isFetchedAfterMount?query.data:null,action=current?bookingReminderAction(current):null;
 const locked=busy||query.isFetching||lost;
 async function confirm(){
  if(!confirmation||locked||running.current)return;
  running.current=true;setBusy(true);setError("");setNotice("");
  try{
   const fresh=await read(),change=bookingReminderChange(confirmation,fresh);
   verify();const payload:unknown=await (await apiRequest("PUT",BOOKING_REMINDER_PATH,change,scope)).json();
   verify();const result=checkedBookingReminderChange(payload,fresh,change);
   setNotice(result.state==="active"?"Booking reminders are on.":"Booking reminders are paused. No more reminders will be sent.");
  }catch{setError("Settings changed or the save could not be verified. Reload before confirming another change.");}
  finally{setConfirmation(null);try{await query.refetch();}finally{running.current=false;setBusy(false);}}
 }
 if(lost)return <p role="alert">Your company or user session changed. Reload Settings.</p>;
 try{verify();}catch{return <p role="alert">Your company or user session changed. Reload Settings.</p>;}
 const lead=current?leadTimeLabel(current.leadMinutes):"";
 return <Card className="space-y-3 p-4 md:p-6" data-testid="booking-reminder-settings">
  <h2 className="text-lg font-semibold">Booking reminders</h2>
  <p className="text-sm text-muted-foreground">When this is on, each customer with a confirmed booking gets one reminder email{lead?" "+lead+" before":" before"} their booking. Customers who opted out are skipped, and nothing is sent during quiet hours.</p>
  {query.isPending&&<p role="status">Checking saved settings…</p>}
  {query.isError&&<p role="alert">Booking reminder settings unavailable.</p>}
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
  {current&&<p className="font-medium">{current.state==="active"?"On":current.state==="paused"?"Paused":current.state==="cancelled"?"Cancelled":"Off"}</p>}
  {current&&!current.available&&<p className="text-sm text-muted-foreground">This server is not sending reminders yet. Your choice is saved and takes effect once reminders are switched on for the server.</p>}
  <div className="flex flex-wrap gap-2">
   {action&&!confirmation&&<Button disabled={locked} onClick={()=>{if(current){setConfirmation(current);setNotice("");setError("");}}}>{action==="pause"?"Pause reminders":"Turn on reminders"}</Button>}
   <Button variant="outline" disabled={locked} onClick={()=>{setConfirmation(null);setError("");setNotice("");void query.refetch();}}>Reload settings</Button>
  </div>
  {confirmation&&<div className="space-y-2 rounded border p-3">
   <p>{bookingReminderAction(confirmation)==="pause"?"Pause booking reminders? Reminders already sent stay sent.":"Email customers with a confirmed booking automatically, once per booking, "+leadTimeLabel(confirmation.leadMinutes)+" before? Upcoming confirmed bookings are included. Opt-outs and quiet hours are still checked."}</p>
   <div className="flex gap-2"><Button disabled={locked||!current||JSON.stringify(current)!==JSON.stringify(confirmation)} onClick={()=>void confirm()}>Confirm</Button><Button variant="outline" disabled={busy} onClick={()=>setConfirmation(null)}>Cancel</Button></div>
  </div>}
 </Card>;
}
