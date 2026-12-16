import { types } from "node:util";

// Detached bounded JSON-like data. Reject proxies before reflection, and never invoke
// caller-provided getters, iterators, serialization hooks or prototype methods.
export function snapshotPlainData(input: unknown): {ok:true;value:unknown}|{ok:false} {
  let count=0;
  const active=new Set<object>();
  function copy(v:unknown,depth:number):unknown {
    if (++count>50000 || depth>32) throw new Error("bounds");
    if (v===null || typeof v==="boolean") return v;
    if (typeof v==="string" && v.length<=8192) return v;
    if (typeof v==="number" && Number.isFinite(v)) return v;
    if (typeof v!=="object" || v===null || types.isProxy(v) || active.has(v)) throw new Error("shape");
    active.add(v);
    const proto=Object.getPrototypeOf(v);
    const keys=Reflect.ownKeys(v);
    if (keys.length>10001) throw new Error("bounds");
    function data(k:PropertyKey):unknown {
      const d=Object.getOwnPropertyDescriptor(v as object,k);
      if (!d || !d.enumerable || !Object.hasOwn(d,"value")) throw new Error("descriptor");
      return d.value;
    }
    let result:unknown;
    if (Array.isArray(v)) {
      if (proto!==Array.prototype) throw new Error("prototype");
      const length=Object.getOwnPropertyDescriptor(v,"length")?.value;
      if (typeof length!=="number" || length>10000 || keys.length!==length+1) throw new Error("array");
      const a:unknown[]=[];
      for(let i=0;i<length;i++) a.push(copy(data(String(i)),depth+1));
      result=a;
    } else {
      if (proto!==Object.prototype && proto!==null) throw new Error("prototype");
      const o:Record<string,unknown>=Object.create(null);
      for(const k of keys) {
        if(typeof k!=="string" || k.length>256) throw new Error("key");
        o[k]=copy(data(k),depth+1);
      }
      result=o;
    }
    active.delete(v);
    return result;
  }
  try { return {ok:true,value:copy(input,0)}; } catch { return {ok:false}; }
}
