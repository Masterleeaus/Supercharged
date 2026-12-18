export const BOOKING_REMINDER_PATH="/api/desk/business/smart-tasks/booking-reminder";
export type BookingReminderState="not_configured"|"draft"|"active"|"paused"|"cancelled";
export type BookingReminderView={companyId:string;taskId:"booking-confirmation-reminder";state:BookingReminderState;revision:number|null;version:string|null;
  available:boolean;channel:"email";leadMinutes:number;consentChecked:true;quietHoursChecked:true;oncePerBooking:true};
export type BookingReminderChange={action:"activate"|"pause";expectedRevision:number|null;confirmed:true};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
function fail():never{throw Error("Booking reminder settings could not be verified. Reload before changing them.");}
export function checkedBookingReminder(payload:unknown,companyId:string):BookingReminderView{
  if(!uuid.test(companyId)||!object(payload)||!object(payload.data))return fail();
  const v=payload.data;
  if(v.companyId!==companyId||v.taskId!=="booking-confirmation-reminder"||typeof v.available!=="boolean"||v.channel!=="email"||
    typeof v.leadMinutes!=="number"||!Number.isInteger(v.leadMinutes)||v.leadMinutes<1||v.leadMinutes>10080||
    v.consentChecked!==true||v.quietHoursChecked!==true||v.oncePerBooking!==true||
    typeof v.state!=="string"||!["not_configured","draft","active","paused","cancelled"].includes(v.state))return fail();
  if(v.state==="not_configured"){if(v.revision!==null||v.version!==null)return fail();}
  else if(typeof v.revision!=="number"||!Number.isInteger(v.revision)||v.revision<1||v.revision>=2147483647||v.version!=="1.0.0")return fail();
  return {companyId,taskId:"booking-confirmation-reminder",state:v.state as BookingReminderState,revision:v.revision as number|null,version:v.version as string|null,
    available:v.available,channel:"email",leadMinutes:v.leadMinutes,consentChecked:true,quietHoursChecked:true,oncePerBooking:true};
}
export function bookingReminderAction(view:BookingReminderView):"activate"|"pause"|null{
  if(view.state==="active")return "pause";
  return ["not_configured","draft","paused"].includes(view.state)?"activate":null;
}
export function bookingReminderChange(confirmed:BookingReminderView,fresh:BookingReminderView):BookingReminderChange{
  if(JSON.stringify(confirmed)!==JSON.stringify(fresh))return fail();
  const action=bookingReminderAction(fresh);if(!action)return fail();
  return {action,expectedRevision:fresh.revision,confirmed:true};
}
export function checkedBookingReminderChange(payload:unknown,previous:BookingReminderView,change:BookingReminderChange){
  const result=checkedBookingReminder(payload,previous.companyId);
  if(result.revision!==(change.expectedRevision===null?2:change.expectedRevision+1)||result.state!==(change.action==="activate"?"active":"paused"))return fail();
  return result;
}
/** "about 24 hours" for 1440; whole hours when the lead time is a whole number of hours. */
export function leadTimeLabel(minutes:number){
  return minutes%60===0?"about "+(minutes/60)+(minutes===60?" hour":" hours"):"about "+minutes+" minutes";
}
