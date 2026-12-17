// Same-tab recovery of a new service only. The canonical UUID makes retries
// safe even when a response was lost; never automatically submit on reload.
import { servicePayload, type ServiceFields } from './business-service-form.ts';
type StoragePort={getItem(key:string):string|null;setItem(key:string,value:string):void;removeItem(key:string):void};
export type NewServiceDraft={creationId:string;fields:ServiceFields;pending:boolean};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function key(companyId:string,actorId:string){
 if(!UUID.test(companyId)||typeof actorId!=='string'||!actorId||actorId.length>128||/\s/.test(actorId))throw Error('Invalid service draft scope');
 return 'supercharged:new-service:v1:'+encodeURIComponent(companyId)+':'+encodeURIComponent(actorId);
}
function object(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v);}
function text(v:unknown,max:number):v is string{return typeof v==='string'&&v.length<=max;}
function checked(v:unknown):NewServiceDraft|null{
 if(!object(v)||Object.keys(v).length!==3||typeof v.creationId!=='string'||!UUID.test(v.creationId)||typeof v.pending!=='boolean'||!object(v.fields))return null;
 const f=v.fields;
 if(Object.keys(f).length!==7||!text(f.name,200)||!text(f.description,5000)||!(f.pricingMode==='fixed'||f.pricingMode==='hourly')||!text(f.rate,32)||!text(f.currency,3)||!text(f.duration,8)||typeof f.active!=='boolean')return null;
 const fields:ServiceFields={name:f.name,description:f.description,pricingMode:f.pricingMode,rate:f.rate,currency:f.currency,duration:f.duration,active:f.active};
 if(v.pending){try{servicePayload(fields);}catch{return null;}}
 return {creationId:v.creationId,fields,pending:v.pending};
}
export function loadNewServiceDraft(storage:StoragePort,companyId:string,actorId:string):NewServiceDraft|null{
 const k=key(companyId,actorId);
 try{
  const raw=storage.getItem(k);if(!raw)return null;
  if(raw.length>16000)throw Error('Invalid service draft');
  const v:unknown=JSON.parse(raw);
  if(!object(v)||v.version!==1||v.companyId!==companyId||v.actorId!==actorId)throw Error('Invalid draft scope');
  const result=checked(v.draft);if(!result)throw Error('Invalid draft');
  return result;
 }catch{return null;}
}
export function saveNewServiceDraft(storage:StoragePort,companyId:string,actorId:string,draft:NewServiceDraft):boolean{
 try{const value=checked(draft);if(!value)return false;storage.setItem(key(companyId,actorId),JSON.stringify({version:1,companyId,actorId,draft:value}));return true;}catch{return false;}
}
export function clearNewServiceDraft(storage:StoragePort,companyId:string,actorId:string):boolean{
 try{storage.removeItem(key(companyId,actorId));return true;}catch{return false;}
}
