import { calendarRows, type Calendar } from "./business-booking-form.ts";
import { eligibleStaff, type Staff } from "./business-job-form.ts";
import type { Service } from "./business-service-form.ts";
import { scopedRows } from "./customer-directory.ts";
import { nextOverdueAction, type OverdueTaskView } from "./overdue-task-settings.ts";

// Query parameter is a presentation hint, never identity, authority or consent.
export const setupBookingsPath="/app/bookings?setup=1";
export const setupAutomationPath="/app/settings?tab=smart-tasks";
export const setupTeamPath="/app/settings?tab=team";
export function isSetupBookingEntry(search:string):boolean{
 return new URLSearchParams(search).get("setup")==="1";
}
export function setupStaffState(rows:Staff[],companyId:string,actorId:string):"none"|"solo"|"team"|"other"{
 const staff=eligibleStaff(rows,companyId);
 if(!staff.length)return "none";
 if(staff.length===1)return staff[0].id===actorId&&staff[0].role==="owner"?"solo":"other";
 return "team";
}
// These are editable form defaults only; booking/availability remains on the server.
// Never choose a staff member other than the signed-in sole owner.
export function suggestedBookingChoices(calendars:Calendar[],services:Service[],staff:Staff[],companyId:string,actorId:string){
 const available=calendarRows(calendars),catalogue=scopedRows(services,companyId);
 if(catalogue.some(s=>typeof s.active!=="boolean"))throw Error("Service state unavailable");
 const active=catalogue.filter(s=>s.active);
 const service=active.length===1?active[0]:null;
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 return {calendarId:available.length===1?available[0].id:0,serviceId:service&&uuid.test(service.id)?service.id:"",staffId:setupStaffState(staff,companyId,actorId)==="solo"?actorId:""};
}
export function setupAutomationStatus(view:OverdueTaskView):"scheduled"|"review"|"paused"|"unavailable"|"configured"{
 if(view.state==="active")return view.scheduleRegistered&&view.rolloutEnabled?"scheduled":"configured";
 if(view.state==="paused")return "paused";
 if(nextOverdueAction(view)==="activate")return "review";
 return "unavailable";
}
