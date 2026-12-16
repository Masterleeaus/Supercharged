// #894: isolated draft-only reference. Context is a detached canonical authorization
// projection, not a caller assertion. No persistence, sync, replay or authorization.
const MAX = Number.MAX_SAFE_INTEGER;
const fields = ['title','notes','description'];
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v);
const integer = v => Number.isSafeInteger(v) && v >= 0;
function record(v, required, optional = []) {
  if (!v || Object.getPrototypeOf(v) !== Object.prototype) return false;
  const d = Object.getOwnPropertyDescriptors(v);
  return Reflect.ownKeys(d).every(k => typeof k === 'string' && (required.includes(k) || optional.includes(k)) && d[k].enumerable && Object.hasOwn(d[k], 'value')) && required.every(k => Object.hasOwn(d,k));
}
function nodes(v) {
  if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype || v.length < 1 || v.length > 16 || Reflect.ownKeys(v).length !== v.length+1) return null;
  const out=[];
  for(let i=0;i<v.length;i++){const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d?.enumerable||!Object.hasOwn(d,'value')||!id(d.value)||out.includes(d.value))return null;out.push(d.value);}
  return out.sort();
}
function clock(v, allowed) {
  if (!record(v,[],allowed)) return null;
  const out={};
  for(const k of allowed){const n=Object.hasOwn(v,k)?v[k]:0;if(!integer(n))return null;Object.defineProperty(out,k,{value:n,enumerable:true,writable:true,configurable:true});}
  return out;
}
function compare(a,b,keys){let less=false,more=false;for(const k of keys){less ||= a[k]<b[k];more ||= a[k]>b[k];}return less&&more?'concurrent':less?'before':more?'after':'equal';}
function values(v){if(!record(v,[],fields))return null;const out={};for(const k of fields)if(Object.hasOwn(v,k)){const x=v[k];if(x!==null&&(typeof x!=='string'||x.length>2048))return null;out[k]=x;}return out;}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const cell=(v,k)=>Object.hasOwn(v,k)?{present:true,value:v[k]}:{present:false};
const denied=reason=>({status:'hold',reason,requiresCanonicalRecheck:true});
export function reconcileDraft(context, local, remote, base=null){
  const keys=['company','actor','draft','schema','revision'];
  if(!record(context,[...keys,'localDevice','remoteDevice','nodes','authorized'])||context.authorized!==true||![context.company,context.actor,context.draft,context.localDevice,context.remoteDevice].every(id)||context.schema!==1||!integer(context.revision)||context.revision===0)return denied('invalid-or-revoked-context');
  const allowed=nodes(context.nodes);
  if(!allowed||context.localDevice===context.remoteDevice||!allowed.includes(context.localDevice)||!allowed.includes(context.remoteDevice))return denied('invalid-nodes');
  function snapshot(v,device){
    if(!record(v,[...keys,'device','clock','values'])||keys.some(k=>v[k]!==context[k])||!allowed.includes(v.device)||(device!==null&&v.device!==device))return null;
    const c=clock(v.clock,allowed),f=values(v.values);return c&&f?{c,f}:null;
  }
  const l=snapshot(local,context.localDevice),r=snapshot(remote,context.remoteDevice);
  if(!l||!r)return denied('invalid-or-foreign-snapshot');
  const order=compare(l.c,r.c,allowed);
  if(order==='equal'&&!same(l.f,r.f))return denied('equal-clock-integrity-conflict');
  if(base!==null){const b=snapshot(base,null);if(!b)return denied('invalid-base');for(const s of [l,r]){const relation=compare(b.c,s.c,allowed);if(!['before','equal'].includes(relation)||(relation==='equal'&&!same(b.f,s.f)))return denied('invalid-base-causality');}}
  if(order!=='concurrent')return {status:'candidate',order,values:order==='before'?r.f:l.f,clock:order==='before'?r.c:l.c,requiresCanonicalRecheck:true};
  if(base===null)return denied('common-base-required');
  const b=snapshot(base,null),merged={},conflicts=[];
  for(const k of fields){const a=cell(l.f,k),z=cell(r.f,k),old=cell(b.f,k);let chosen;
    if(same(a,z))chosen=a;else if(same(a,old))chosen=z;else if(same(z,old))chosen=a;else{conflicts.push({id:JSON.stringify([context.company,context.actor,context.draft,context.revision,k,l.c,r.c]),field:k,local:a,remote:z});continue;}
    if(chosen.present)merged[k]=chosen.value;
  }
  if(conflicts.length)return {status:'review',order,conflicts,uncontestedValues:merged,requiresCanonicalRecheck:true};
  const joined=Object.fromEntries(allowed.map(k=>[k,Math.max(l.c[k],r.c[k])]));
  if(joined[context.localDevice]===MAX)return denied('clock-exhausted');
  // This is a proposed next clock, not a committed tick; real owner must CAS.
  joined[context.localDevice]++;
  return {status:'candidate',order,values:merged,clock:joined,requiresCanonicalRecheck:true};
}
