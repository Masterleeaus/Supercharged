import {useRef,useState} from "react";
// Deliberately memory-only. No durable plaintext copy of customer notes on a shared device.
// Uncertain responses retain the exact immutable ID/payload for explicit retry.
export function useCaptureRetry<T>(send:(body:T)=>Promise<unknown>,onSaved:()=>void){
 const pending=useRef<T|null>(null),lock=useRef(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
 async function submit(body?:T){if(lock.current||(!pending.current&&!body))return;pending.current??=body!;lock.current=true;setBusy(true);
 try{await send(pending.current);pending.current=null;setUncertain(false);onSaved();}
 catch{setUncertain(true);}
 finally{lock.current=false;setBusy(false);}}
 return {submit,busy,uncertain};
}
