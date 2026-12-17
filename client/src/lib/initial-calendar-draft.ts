// Local same-tab convenience only: confirmed progress remains canonical server records.
// Never store auth tokens, consent, customer records or automatic activation state.
export type CalendarDraftHours={day:number;enabled:boolean;start:string;end:string};
export type CalendarDraft={name:string;timezone:string;hours:CalendarDraftHours[];buffer:string};
type DraftStorage={getItem(key:string):string|null;setItem(key:string,value:string):void;removeItem(key:string):void};
const ttl=24*60*60*1000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const clock=/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
export function initialCalendarDefaults(timezone:string):CalendarDraft{
  return {name:"Business hours",timezone,hours:Array.from({length:7},(_,i)=>({day:i+1,enabled:i<5,start:"09:00",end:"17:00"})),buffer:"0"};
}
function key(companyId:string,actorId:string):string{
  if(!uuid.test(companyId)||typeof actorId!=="string"||!actorId||actorId.length>128||/\s/.test(actorId))throw Error("Invalid draft scope");
  return "supercharged:first-calendar:v1:"+encodeURIComponent(companyId)+":"+encodeURIComponent(actorId);
}
function text(value:unknown,max:number):value is string{return typeof value==="string"&&value.length<=max&&!/[\p{Cc}\p{Cf}]/u.test(value);}
function valid(value:unknown):CalendarDraft|null{
  if(!object(value)||Object.keys(value).length!==4||!text(value.name,255)||!text(value.timezone,64)||!text(value.buffer,8)||!Array.isArray(value.hours)||value.hours.length!==7)return null;
  const hours:CalendarDraftHours[]=[];
  for(let i=0;i<7;i++){
    const row:unknown=value.hours[i];
    if(!object(row)||Object.keys(row).length!==4||row.day!==i+1||typeof row.enabled!=="boolean"||
      typeof row.start!=="string"||(row.start!==""&&!clock.test(row.start))||typeof row.end!=="string"||(row.end!==""&&!clock.test(row.end)))return null;
    hours.push({day:i+1,enabled:row.enabled,start:row.start,end:row.end});
  }
  return {name:value.name,timezone:value.timezone,hours,buffer:value.buffer};
}
export function loadCalendarDraft(storage:DraftStorage,companyId:string,actorId:string,now=Date.now()):CalendarDraft|null{
  try{
    const k=key(companyId,actorId),raw=storage.getItem(k);
    if(!raw)return null;
    if(raw.length>4096){storage.removeItem(k);return null;}
    const envelope:unknown=JSON.parse(raw);
    if(!object(envelope)||Object.keys(envelope).length!==5||envelope.version!==1||envelope.companyId!==companyId||envelope.actorId!==actorId||
      typeof envelope.savedAt!=="number"||!Number.isSafeInteger(envelope.savedAt)||envelope.savedAt>now||now-envelope.savedAt>=ttl){
      storage.removeItem(k);return null;
    }
    const result=valid(envelope.draft);
    if(!result)storage.removeItem(k);
    return result;
  }catch{return null;}
}
export function saveCalendarDraft(storage:DraftStorage,companyId:string,actorId:string,draft:CalendarDraft,now=Date.now()):boolean{
  try{
    const checked=valid(draft);if(!checked||!Number.isSafeInteger(now))return false;
    storage.setItem(key(companyId,actorId),JSON.stringify({version:1,companyId,actorId,savedAt:now,draft:checked}));return true;
  }catch{return false;}
}
export function clearCalendarDraft(storage:DraftStorage,companyId:string,actorId:string):void{
  try{storage.removeItem(key(companyId,actorId));}catch{/* unavailable storage does not prevent setup */}
}

// The first reviewed suggestion seeds only an empty draft. Later service choices
// cannot overwrite calendar edits, even if the user returns to step one.
export function seedCalendarDraft(storage:DraftStorage,companyId:string,actorId:string,suggestion:CalendarDraft,now=Date.now()):CalendarDraft|null{
  const existing=loadCalendarDraft(storage,companyId,actorId,now);if(existing)return existing;
  const checked=valid(suggestion);if(!checked)return null;
  saveCalendarDraft(storage,companyId,actorId,checked,now);return checked;
}
