import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AuthStorage } from "@/lib/auth-storage";
import { apiRequest } from "@/lib/queryClient";
import { checkedWorkspaceAuthorization } from "@/lib/workspace-company-request";
import { staffSearchPath, eligibleStaff } from "@/lib/business-job-form";
import { OVERDUE_TASK_PATH, checkedOverdueTask } from "@/lib/overdue-task-settings";
import { setupStaffState, setupAutomationStatus, setupBookingsPath, setupAutomationPath, setupTeamPath } from "@/lib/business-setup-review";
import { BusinessSetupProgress } from "./BusinessSetupProgress";

export function BusinessSetupReview({companyId,actorId}:{companyId:string;actorId:string}){
 const scope={expectedCompanyId:companyId,expectedActorId:actorId};
 function verify(){checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),companyId,actorId);if(AuthStorage.isSessionTimedOut())throw Error("Session expired.");}
 async function read(path:string):Promise<unknown>{
   verify();const data:unknown=await (await apiRequest("GET",path,undefined,scope)).json();verify();return data;
 }
 const staff=useQuery({queryKey:["setup-review-staff",companyId,actorId],queryFn:async()=>{
   const response=await read(staffSearchPath("",0)) as {data:unknown};return eligibleStaff(response.data,companyId);
 },retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
 const automation=useQuery({queryKey:["overdue-task-settings",companyId,actorId],queryFn:async()=>checkedOverdueTask(await read(OVERDUE_TASK_PATH),companyId),retry:false,staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:true});
 try{verify();}catch{return <p role="alert">Your company or user session changed. Reload before continuing.</p>;}
 const staffing=staff.isSuccess&&staff.isFetchedAfterMount&&!staff.isFetching?setupStaffState(staff.data,companyId,actorId):null;
 const task=automation.isSuccess&&automation.isFetchedAfterMount&&!automation.isFetching?setupAutomationStatus(automation.data):null;
 return <Card className="space-y-4 p-4 md:p-6" data-testid="business-setup-review">
   <div><h2 className="text-lg font-semibold">Review your setup · 3 of 3 (optional)</h2><p className="text-sm text-muted-foreground">Your services and calendar are saved. Check staffing and the recommended internal automation, or skip this review and continue to bookings. No invitations or automations are enabled here.</p></div>
   <BusinessSetupProgress serviceReady={true} calendarReady={true}/>
   <div className="grid gap-3 md:grid-cols-2">
     <div className="space-y-2 rounded border p-3">
       <h3 className="font-medium">Staffing</h3>
       <p className="text-sm">{staffing==="solo"?"Your active owner membership is the sole eligible staff record. It can be preselected for your first booking.":staffing==="team"?"Active team members are available. Choose the correct person when booking.":staffing==="other"?"An active staff record exists. Select the appropriate person in Bookings.":staffing==="none"?"No eligible staff found. Review team access before booking.":staff.isError?"Staff access could not be verified.":"Checking active staff…"}</p>
       {staff.isError&&<Button variant="outline" size="sm" onClick={()=>void staff.refetch()}>Retry staff check</Button>}
       <a className="block text-sm font-medium underline" href={setupTeamPath}>Manage team or invite staff (optional)</a>
     </div>
     <div className="space-y-2 rounded border p-3">
       <h3 className="font-medium">Recommended Smart Task</h3>
       <p className="text-sm font-medium">Overdue invoice check</p><p className="text-sm">Internal daily review. No model calls or customer contact.</p>
       <p className="text-sm text-muted-foreground">{task==="scheduled"?"Already scheduled.":task==="review"?"Available to enable after your confirmation.":task==="paused"?"Previously paused. Your choice is preserved.":task==="configured"?"Configured; check execution and schedule status.":task==="unavailable"?"Activation is not currently available for this company.":automation.isError?"Settings could not be verified.":"Checking saved settings…"}</p>
       {automation.isError&&<Button variant="outline" size="sm" onClick={()=>void automation.refetch()}>Retry automation check</Button>}
       <a className="block text-sm font-medium underline" href={setupAutomationPath}>Review Smart Task settings (optional)</a>
     </div>
   </div>
   <div className="flex flex-wrap items-center gap-3"><Button asChild><a href={setupBookingsPath}>Open bookings</a></Button><a className="text-sm underline" href="/app">Return to dashboard</a></div>
   <p className="text-xs text-muted-foreground">Booking availability and prices must still be verified. No customer, booking, external consent or AI team has been created by this review.</p>
 </Card>;
}
