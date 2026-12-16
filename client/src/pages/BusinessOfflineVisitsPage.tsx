import {useEffect,useRef,useState} from "react";
import {Button} from "@/components/ui/button";
import {Card} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {AuthStorage} from "@/lib/auth-storage";
import {checkedWorkspaceAuthorization,workspaceActorId} from "@/lib/workspace-company-request";
import {apiRequest} from "@/lib/queryClient";
import {checkedVisit,offlineVisitPath,openOfflineVisitQueue,type VisitEvidence,type QueueItem,type CompletionDraft} from "@/lib/offline-visit-queue";

type Vault=Awaited<ReturnType<typeof openOfflineVisitQueue>>;
type Scope={companyId:string;actorId:string};
function currentScope():Scope{
 const header=AuthStorage.getAuthHeader();
 if(!header||AuthStorage.isSessionTimedOut())throw Error("Sign in again before using offline operations.");
 // The JWT is only a local stale-session guard. Server verifies actual authority.
 const part=header.split(".")[1];
 const claims=JSON.parse(atob(part.replace(/-/g,"+").replace(/_/g,"/")));
 if(typeof claims.companyId!=="string")throw Error("Select a company first.");
 return {companyId:claims.companyId,actorId:workspaceActorId(header,claims.companyId)};
}
function message(error:unknown){return error instanceof Error?error.message:"Offline operation failed.";}
export default function BusinessOfflineVisitsPage(){
 const [secret,setSecret]=useState("");
 const [unlocked,setUnlocked]=useState(false);
 const [visits,setVisits]=useState<VisitEvidence[]>([]);
 const [items,setItems]=useState<QueueItem[]>([]);
 const [selected,setSelected]=useState("");
 const [note,setNote]=useState("");
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState<string|null>(null);
 const [removeArmed,setRemoveArmed]=useState<string|null>(null);
 const vault=useRef<Vault|null>(null),epoch=useRef(0),scope=useRef<Scope|null>(null);
 const alive=useRef(true);
 function lock(){
  epoch.current++;vault.current?.close();vault.current=null;scope.current=null;
  setUnlocked(false);setVisits([]);setItems([]);setSelected("");setNote("");setSecret("");setBusy(false);setError(null);setRemoveArmed(null);
 }
 useEffect(()=>{
  alive.current=true;
  const check=()=>{
   if(!scope.current)return;
   try{const now=currentScope();if(now.companyId!==scope.current.companyId||now.actorId!==scope.current.actorId)lock();}
   catch{lock();}
  };
  window.addEventListener("storage",check);window.addEventListener("focus",check);
  const interval=window.setInterval(check,1000);
  return()=>{alive.current=false;epoch.current++;vault.current?.close();vault.current=null;scope.current=null;window.removeEventListener("storage",check);window.removeEventListener("focus",check);window.clearInterval(interval);};
 },[]);
 const authorize=(s:Scope,generation:number)=>{
  if(!alive.current||epoch.current!==generation)throw Error("Device vault locked.");
  if(AuthStorage.isSessionTimedOut())throw Error("Sign in again before synchronizing.");
  checkedWorkspaceAuthorization(AuthStorage.getAuthHeader(),s.companyId,s.actorId);
 };
 async function request(s:Scope,g:number,method:string,path:string,body?:unknown){
  authorize(s,g);
  try{
   const res=await apiRequest(method,path,body,{expectedCompanyId:s.companyId,expectedActorId:s.actorId});
   authorize(s,g);const result=await res.json();authorize(s,g);return result.data;
  }catch(e){
   const status=(e as {status?:number}|null)?.status;
   if(epoch.current===g&&(status===401||status===403||(status===404&&path===offlineVisitPath))){
    lock();setError("Server access is no longer available. The encrypted vault is locked.");
   }
   throw e;
  }
 }
 async function reloadVisits(s:Scope,g:number){
  const data=await request(s,g,"GET",offlineVisitPath);
  if(!Array.isArray(data)||data.length>100)throw Error("Visit list could not be verified.");
  const rows=data.map(v=>checkedVisit(v,s.companyId));
  if(rows.some(v=>v.status!=="in_progress"||v.jobStatus!=="in_progress")||new Set(rows.map(v=>v.id)).size!==rows.length)throw Error("Visit list changed.");
  authorize(s,g);setVisits(rows);setSelected("");
 }
 async function unlock(){
  const g=++epoch.current;setBusy(true);setError(null);
  try{
   const s=currentScope();scope.current=s;
   const opened=await openOfflineVisitQueue(s.companyId,s.actorId,secret,()=>authorize(s,g));
   if(!alive.current||epoch.current!==g){opened.close();return;}
   vault.current=opened;const rows=await opened.queue.items();authorize(s,g);
   setItems(rows);setUnlocked(true);setSecret("");
   try{await reloadVisits(s,g);}catch(e){if(epoch.current===g)setError(message(e));}
  }catch(e){if(epoch.current===g){vault.current?.close();vault.current=null;scope.current=null;setError(message(e));}}
  finally{if(epoch.current===g)setBusy(false);}
 }
 async function act(work:(v:Vault,s:Scope,g:number)=>Promise<void>){
  const v=vault.current,s=scope.current,g=epoch.current;
  if(!v||!s||busy)return;
  setBusy(true);setError(null);
  try{authorize(s,g);await work(v,s,g);const rows=await v.queue.items();authorize(s,g);setItems(rows);}
  catch(e){if(epoch.current===g)setError(message(e));}
  finally{if(epoch.current===g)setBusy(false);}
 }
 const path=(d:CompletionDraft)=>offlineVisitPath+"/"+d.jobId+"/"+d.visitId;
 return <div className="mx-auto max-w-3xl space-y-4">
  <h1 className="text-2xl font-semibold">Offline field operations</h1>
  <p className="text-sm text-muted-foreground">Capture completion evidence while disconnected. A queued entry does not complete a job. Synchronization requires current authorization and verified canonical visit evidence.</p>
  {!unlocked?<Card className="space-y-3 p-4">
   <h2 className="font-semibold">Encrypted device vault</h2>
   <p className="text-sm">Use a private generated recovery key. The key is never stored by this workspace. Keep it securely; without it saved evidence cannot be recovered. Do not use a shared device.</p>
   <Input aria-label="Device recovery key" type="password" autoComplete="off" value={secret} onChange={e=>setSecret(e.target.value)} disabled={busy}/>
   <div className="flex flex-wrap gap-2"><Button disabled={busy||!secret} onClick={()=>void unlock()}>Unlock</Button>
    <Button variant="outline" disabled={busy} onClick={()=>setSecret(Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join(""))}>Generate new key</Button>
    <Button variant="outline" disabled={!secret||busy} onClick={()=>{if(!navigator.clipboard){setError("Secure clipboard unavailable. Use a private saved recovery key.");return;}void navigator.clipboard.writeText(secret).catch(e=>setError(message(e)));}}>Copy key securely</Button></div>
   <p className="text-xs text-muted-foreground">Generate only for a new vault. Copy the key to a secure password manager before unlocking. Existing entries need their original key.</p>
  </Card>:<>
   <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={()=>void act((_v,s,g)=>reloadVisits(s,g))}>Refresh assigned visits</Button>
   <Button variant="outline" onClick={lock}>Lock device vault</Button></div>
   <Card className="space-y-3 p-4"><h2 className="font-semibold">Capture completion evidence</h2>
    <select aria-label="In-progress visit" className="w-full rounded border bg-background p-2" value={selected} disabled={busy} onChange={e=>setSelected(e.target.value)}>
     <option value="">Select a previously loaded visit</option>{visits.map(v=><option key={v.id} value={v.id}>{v.title} · {v.id.slice(0,8)}</option>)}
    </select>
    <Textarea aria-label="Completion evidence" maxLength={4000} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/>
    <Button disabled={busy||!selected||!note.trim()} onClick={()=>void act(async(v,_s,g)=>{const row=visits.find(r=>r.id===selected);if(!row)throw Error("Refresh visits.");await v.queue.enqueue(row,note);if(epoch.current===g){setNote("");setSelected("");}})}>Save encrypted completion</Button>
   </Card>
   <Card className="space-y-3 p-4"><h2 className="font-semibold">Completion queue</h2>
    {!items.length&&<p className="text-sm">No saved completion evidence.</p>}
    {items.map(item=><div key={item.id} className="space-y-2 rounded border p-3">
     <p className="font-medium">Visit {item.draft.visitId.slice(0,8)} · {item.status.replace("-"," ")}</p>
     <p className="whitespace-pre-wrap break-words text-sm">{item.draft.note}</p>
     <div className="flex flex-wrap gap-2">
      {item.status!=="verified"&&item.status!=="held"&&<Button disabled={busy} onClick={()=>void act((v,s,g)=>v.queue.syncOne(item.id,{
       read:d=>request(s,g,"GET",path(d)),
       complete:d=>request(s,g,"POST",path(d)+"/complete",{assignedUserId:d.assignedUserId,revision:d.revision,note:d.note}),
      }))}>{item.status==="reconcile"?"Check recorded outcome":"Synchronize"}</Button>}
      <Button variant="outline" disabled={busy} onClick={()=>setRemoveArmed(item.id)}>Remove local evidence</Button>
     </div>
     {removeArmed===item.id&&<div role="alert" className="space-y-2 rounded border p-3"><p>Remove this encrypted local evidence? This cannot undo any recorded visit completion.</p><div className="flex gap-2"><Button variant="destructive" disabled={busy} onClick={()=>void act(async v=>{await v.queue.remove(item.id);setRemoveArmed(null);})}>Confirm removal</Button><Button variant="outline" disabled={busy} onClick={()=>setRemoveArmed(null)}>Keep evidence</Button></div></div>}
    </div>)}
   </Card>
  </>}
  {busy&&<p role="status">Checking device evidence…</p>}{error&&<p role="alert" className="text-destructive">{error}</p>}
  <p className="text-xs text-muted-foreground">Keep this workspace open to capture previously loaded visits when disconnected. After a browser restart, unlock the vault to recover queued evidence. Revocation is checked on reconnect; offline access cannot receive remote revocation instantly.</p>
 </div>;
}
