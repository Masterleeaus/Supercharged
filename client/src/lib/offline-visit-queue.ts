// Offline Operations Module: browser persistence adapter for the existing
// Interaction Engine outbox. No alternate business authority or generic sender.
import {DeskInteractionOutbox} from "../../../server/engines/interaction/desk-adapter.ts";
import {encryptJson} from "../../../server/engines/interaction/offline/crypto.ts";
import type {OutboxEnvelope,StorageAdapter} from "../../../server/engines/interaction/offline/types.ts";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REV=/^\d{1,15}\.\d{6}$/;
const DAY=86400000,MAX_ATTEMPTS=4;
export const offlineVisitCapability="business.visit.complete.v1";
export const offlineVisitPath="/api/desk/business/offline-visits";
export type VisitEvidence={id:string;companyId:string;jobId:string;assignedUserId:string;status:string;jobStatus:string;title:string;revision:string;completedAt:string|null;completionNote:string|null};
export type CompletionDraft={jobId:string;visitId:string;assignedUserId:string;revision:string;note:string};
type Scope={companyId:string;actorId:string;deviceId:string};
export type FieldEnvelope=OutboxEnvelope&{observedAt?:number;notBefore?:number};
export type FieldStorage=StorageAdapter<FieldEnvelope>;
type Exclusive=<T>(work:()=>Promise<T>)=>Promise<T>;
type Transport={read:(draft:CompletionDraft)=>Promise<unknown>;complete:(draft:CompletionDraft)=>Promise<unknown>};
export type QueueItem={id:string;draft:CompletionDraft;status:"queued"|"retry-wait"|"reconcile"|"verified"|"held";attempts:number;editVersion:string};
export type DraftEditResult={status:"saved"|"unchanged"|"conflict";current:QueueItem};

const isId=(v:unknown):v is string=>typeof v==="string"&&UUID.test(v);
function record(v:unknown):Record<string,unknown>{
 if(!v||typeof v!=="object"||Array.isArray(v))throw Error("Invalid visit evidence.");
 return v as Record<string,unknown>;
}
export function checkedVisit(value:unknown,companyId:string):VisitEvidence{
 const r=record(value);
 if(r.companyId!==companyId||!isId(r.id)||!isId(r.jobId)||!isId(r.assignedUserId)||typeof r.title!=="string"||
    typeof r.revision!=="string"||!REV.test(r.revision)||typeof r.status!=="string"||!["scheduled","arrived","in_progress","completed","cancelled"].includes(r.status)||
    typeof r.jobStatus!=="string"||!["draft","scheduled","in_progress","completed","cancelled"].includes(r.jobStatus)||
    !(r.completedAt===null||typeof r.completedAt==="string"&&Number.isFinite(Date.parse(r.completedAt)))||
    !(r.completionNote===null||typeof r.completionNote==="string"&&r.completionNote.length<=4000))throw Error("Visit evidence could not be verified.");
 return r as VisitEvidence;
}
export function completionDraft(value:VisitEvidence,note:string):CompletionDraft{
 if(value.status!=="in_progress"||value.jobStatus!=="in_progress"||!isId(value.assignedUserId)||!REV.test(value.revision)||!note.trim()||note.length>4000)throw Error("Only an in-progress assigned visit with completion evidence can be queued.");
 return {jobId:value.jobId,visitId:value.id,assignedUserId:value.assignedUserId,revision:value.revision,note:note.trim()};
}
function checkedDraft(value:unknown):CompletionDraft{
 const r=record(value);
 if(Object.keys(r).length!==5||!isId(r.jobId)||!isId(r.visitId)||!isId(r.assignedUserId)||typeof r.revision!=="string"||!REV.test(r.revision)||typeof r.note!=="string"||!r.note.trim()||r.note.trim()!==r.note||r.note.length>4000)throw Error("Invalid queued completion.");
 return r as CompletionDraft;
}
function matches(r:VisitEvidence,d:CompletionDraft){
 return r.id===d.visitId&&r.jobId===d.jobId&&r.assignedUserId===d.assignedUserId;
}
function verified(r:VisitEvidence,d:CompletionDraft){
 return matches(r,d)&&r.status==="completed"&&r.completedAt!==null&&r.completionNote===d.note;
}
function retryable(e:unknown){const status=(e as {status?:unknown}|null)?.status;return status===undefined||[408,429,500,502,503,504].includes(Number(status));}
export class OfflineVisitQueue{
 private readonly outbox:DeskInteractionOutbox;
 constructor(private readonly scope:Scope,private readonly store:FieldStorage,private readonly secret:string,private readonly exclusive:Exclusive,private readonly authorize:()=>void,private readonly clock=()=>Date.now()){
  if(!isId(scope.companyId)||!scope.actorId||!isId(scope.deviceId)||! /^[a-f0-9]{64}$/.test(secret))throw Error("Use a generated 64-character hexadecimal device recovery key.");
  this.outbox=new DeskInteractionOutbox({secret,persistence:{forCompany:co=>{if(co!==scope.companyId)throw Error("Company changed.");return store;}}});
 }
 private async command(e:FieldEnvelope){
  const cmd=await this.outbox.decrypt(this.scope.companyId,e.id);
  if(cmd.id!==e.id||cmd.capability!==offlineVisitCapability||cmd.metadata.user_id!==this.scope.actorId||cmd.metadata.device_id!==this.scope.deviceId||cmd.createdAt!==e.queuedAt)throw Error("Queued completion scope changed.");
  checkedDraft(cmd.payload);return cmd;
 }
 private async draft(e:FieldEnvelope){return checkedDraft((await this.command(e)).payload);}
 private item(e:FieldEnvelope,draft:CompletionDraft):QueueItem{
  const status=e.status==="synced"?"verified":e.status==="syncing"||e.status==="conflict"?"reconcile":e.status==="failed"?"held":e.notBefore!==undefined&&this.clock()<e.notBefore?"retry-wait":"queued";
  return {id:e.id,draft,status,attempts:e.attempts,editVersion:e.iv};
 }
 async items():Promise<QueueItem[]>{
  return this.exclusive(async()=>{
   this.authorize();const rows=await this.store.all();const result:QueueItem[]=[];
   for(const e of rows){
    const draft=await this.draft(e);this.authorize();
    result.push(this.item(e,draft));
   }
   return result;
  });
 }
 async enqueue(visit:VisitEvidence,note:string){
  return this.exclusive(async()=>{
   this.authorize();const d=completionDraft(checkedVisit(visit,this.scope.companyId),note);const rows=await this.store.all();
   if(rows.length>=100)throw Error("Queue full. Reconcile or remove saved entries first.");
   for(const e of rows)if((await this.draft(e)).visitId===d.visitId&&e.status!=="synced")throw Error("This visit already has queued evidence. Reconcile it first.");
   this.authorize();
   const envelope=await this.outbox.enqueue({companyId:this.scope.companyId,userId:this.scope.actorId,deviceId:this.scope.deviceId,capability:offlineVisitCapability,payload:d});
   return envelope.id;
  });
 }
 // A local draft is editable only before dispatch. The original authenticated
 // encrypted command is the common base; its random IV is the edit version.
 // Within the same device Web Lock, concurrent divergent notes are preserved
 // for explicit human reconciliation, never last-writer-wins.
 async editPending(id:string,expectedVersion:string,baseNote:string,proposedNote:string):Promise<DraftEditResult>{
  return this.exclusive(async()=>{
   this.authorize();
   if(typeof proposedNote!=="string"||!proposedNote.trim()||proposedNote.length>4000)throw Error("Enter completion evidence (1–4000 characters).");
   const e=await this.store.get(id);
   if(!e)throw Error("Queued evidence was removed. Refresh before editing.");
   const cmd=await this.command(e),draft=checkedDraft(cmd.payload),note=proposedNote.trim();
   this.authorize();
   if(e.status!=="pending")throw Error("Evidence may have been dispatched. Reconcile the recorded outcome; editing is disabled.");
   if(note===draft.note)return {status:"unchanged",current:this.item(e,draft)};
   if(e.iv!==expectedVersion||draft.note!==baseNote)return {status:"conflict",current:this.item(e,draft)};
   const updated={...draft,note};
   const encrypted=await encryptJson({...cmd,payload:updated},this.secret);
   this.authorize();
   const next={...e,...encrypted};
   await this.store.put(id,next);this.authorize();
   return {status:"saved",current:this.item(next,updated)};
  });
 }
 async syncOne(id:string,transport:Transport,expectedVersion:string):Promise<void>{
  return this.exclusive(async()=>{
   this.authorize();let e=await this.store.get(id);
   if(!e||e.status==="synced"||e.status==="failed")return;
   const d=await this.draft(e);
   if(e.iv!==expectedVersion)throw Error("Queued evidence changed. Refresh and review before synchronizing.");
   const now=this.clock(),queued=Date.parse(e.queuedAt);
   if(!Number.isSafeInteger(now)||!Number.isFinite(queued)||now<queued||now<(e.observedAt??0))throw Error("Device clock changed. Reconcile online before continuing.");
   // Once a send may have happened, only a fresh canonical read is allowed.
   if(e.status==="syncing"||e.status==="conflict"){
    const current=checkedVisit(await transport.read(d),this.scope.companyId);this.authorize();
    if(verified(current,d))await this.outbox.markSynced(this.scope.companyId,id);
    else if(e.status==="syncing")await this.outbox.markConflict(this.scope.companyId,id,"reconcile-required");
    return;
   }
   if(e.status!=="pending")throw Error("Unknown queued state.");
   if(now-queued>DAY||e.attempts>=MAX_ATTEMPTS){await this.outbox.markFailed(this.scope.companyId,id,"expired-or-exhausted");return;}
   if(now<(e.notBefore??0))return;
   let current:VisitEvidence;
   try{current=checkedVisit(await transport.read(d),this.scope.companyId);this.authorize();}
   catch(error){
    this.authorize();
    if(!retryable(error)){await this.outbox.markConflict(this.scope.companyId,id,"preflight-reconcile");return;}
    const attempts=e.attempts+1;await this.store.put(id,{...e,attempts,observedAt:now,notBefore:now+Math.min(30000,1000*2**attempts),status:attempts>=MAX_ATTEMPTS?"failed":"pending"});
    return;
   }
   if(verified(current,d)){await this.outbox.markSynced(this.scope.companyId,id);return;}
   if(!matches(current,d)||current.revision!==d.revision||current.status!=="in_progress"||current.jobStatus!=="in_progress"){
    await this.outbox.markConflict(this.scope.companyId,id,"changed-assignment-or-evidence");return;
   }
   this.authorize();
   // The storage adapter acknowledges only IDB transaction completion. The
   // Web Lock serializes tabs until the send/readback settles or the tab dies.
   e={...e,observedAt:now};await this.store.put(id,e);
   await this.outbox.markSyncing(this.scope.companyId,id);
   try{
    this.authorize();const result=record(await transport.complete(d));this.authorize();
    if(!["committed","already-recorded"].includes(String(result.outcome))||!verified(checkedVisit(result.visit,this.scope.companyId),d))throw Error("Unverified completion response.");
    await this.outbox.markSynced(this.scope.companyId,id);
   }catch{
    // Never replay a possibly committed effect. Keep encrypted evidence.
    await this.outbox.markConflict(this.scope.companyId,id,"reconcile-required");
   }
  });
 }
 async remove(id:string,expectedVersion:string){return this.exclusive(async()=>{this.authorize();const e=await this.store.get(id);if(e){await this.draft(e);this.authorize();if(e.iv!==expectedVersion)throw Error("Queued evidence changed. Refresh and review before removal.");await this.outbox.remove(this.scope.companyId,id);}});}
}
// Same StorageAdapter contract as the existing Interaction Engine. Unlike
// request-success-only persistence, resolve writes only after durable commit.
class BrowserFieldStore implements FieldStorage{
 constructor(private readonly db:IDBDatabase){}
 private request<T>(storeName:string,mode:IDBTransactionMode,op:(store:IDBObjectStore)=>IDBRequest):Promise<T>{
  return new Promise((resolve,reject)=>{
   const tx=this.db.transaction(storeName,mode);let value:T;
   const req=op(tx.objectStore(storeName));req.onsuccess=()=>{value=req.result as T;};
   tx.oncomplete=()=>resolve(value);
   tx.onabort=()=>reject(tx.error??Error("Device storage transaction aborted."));
   tx.onerror=()=>reject(tx.error??Error("Device storage failed."));
  });
 }
 put(id:string,v:FieldEnvelope){return this.request<void>("commands","readwrite",s=>s.put(v,id));}
 get(id:string){return this.request<FieldEnvelope|undefined>("commands","readonly",s=>s.get(id));}
 all(){return this.request<FieldEnvelope[]>("commands","readonly",s=>s.getAll());}
 delete(id:string){return this.request<void>("commands","readwrite",s=>s.delete(id));}
 async device(){
  const existing=await this.request<string|undefined>("meta","readonly",s=>s.get("device"));
  if(existing){if(!isId(existing))throw Error("Invalid device identity.");return existing;}
  const id=crypto.randomUUID();await this.request<void>("meta","readwrite",s=>s.add(id,"device"));return id;
 }
}
export async function openOfflineVisitQueue(companyId:string,actorId:string,secret:string,authorize:()=>void){
 if(!globalThis.indexedDB||!globalThis.navigator?.locks||!globalThis.crypto?.subtle)throw Error("Encrypted offline storage and cross-tab locks are unavailable on this device.");
 authorize();
 const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify([companyId,actorId])));
 const name="titan-zero-interaction-field-v1-"+Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
 const exclusive:Exclusive=work=>navigator.locks.request(name,{mode:"exclusive"},work);
 return exclusive(async()=>{
  authorize();const db=await new Promise<IDBDatabase>((resolve,reject)=>{
   const req=indexedDB.open(name,1);
   req.onupgradeneeded=()=>{req.result.createObjectStore("commands");req.result.createObjectStore("meta");};
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error??Error("Device storage unavailable."));
   req.onblocked=()=>reject(Error("Close the other field workspace and retry."));
  });
  try{const store=new BrowserFieldStore(db),deviceId=await store.device();authorize();
   return {queue:new OfflineVisitQueue({companyId,actorId,deviceId},store,secret,exclusive,authorize),close:()=>db.close()};
  }catch(e){db.close();throw e;}
 });
}
