// #881 isolated proposal contract. No scheduler, writes, provider, or time-zone resolver.
// Trusted canonical snapshot and resolver are supplied by the eventual #706/#630 owner.
const DAY = 86400000;
const MAX_COUNT = 3660;
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const int = (v,min,max) => Number.isSafeInteger(v) && v >= min && v <= max;
const fail = code => { throw new RangeError(code); };
function record(v, keys) {
  if (!v || Object.getPrototypeOf(v) !== Object.prototype || Reflect.ownKeys(v).length !== keys.length || !keys.every(k => {const d=Object.getOwnPropertyDescriptor(v,k);return d?.enumerable && Object.hasOwn(d,'value');})) fail('shape');
}
function list(v,max) {
  if (!Array.isArray(v) || Object.getPrototypeOf(v)!==Array.prototype || v.length>max || Reflect.ownKeys(v).length!==v.length+1) fail('array');
  return Array.from({length:v.length},(_,i)=>{const d=Object.getOwnPropertyDescriptor(v,String(i));if(!d?.enumerable||!Object.hasOwn(d,'value'))fail('array');return d.value;});
}
function date(v) {
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))fail('date');
  const n=Date.parse(v+'T00:00:00Z');
  if(!Number.isFinite(n)||n<Date.UTC(1970,0,1)||new Date(n).toISOString().slice(0,10)!==v)fail('date');return n;
}
const time = v => typeof v==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
function local(v){if(typeof v!=='string'||v.length!==16||v[10]!=='T'||!time(v.slice(11)))fail('local');date(v.slice(0,10));return v;}
const dateKey = n => {const s=new Date(n).toISOString().slice(0,10);date(s);return s;};
const compare=(a,b)=>a<b?-1:a>b?1:0;
const key=(s,original)=>JSON.stringify([s.company,s.series,original]);
const scopeKeys=['company','series','version'];
function scoped(v,keys,s){record(v,[...scopeKeys,...keys]);if(scopeKeys.some(k=>v[k]!==s[k]))fail('scope');}
// Monthly count includes skipped short-month positions; no overflow into subsequent month.
function originalAt(s,anchor,n){
  if(s.frequency!=='monthly')return dateKey(anchor+n*s.interval*(s.frequency==='weekly'?7:1)*DAY)+'T'+s.at;
  const d=new Date(anchor), month=d.getUTCMonth()+n*s.interval;
  const first=new Date(Date.UTC(d.getUTCFullYear(),month,1));
  const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
  if(d.getUTCDate()>last && s.shortMonth==='skip')return null;
  return dateKey(Date.UTC(first.getUTCFullYear(),first.getUTCMonth(),Math.min(d.getUTCDate(),last)))+'T'+s.at;
}
function unique(rows,validate){const m=new Map();for(const r of list(rows,MAX_COUNT)){validate(r);const sig=JSON.stringify(r);if(m.has(r.occurrenceId)&&m.get(r.occurrenceId).sig!==sig)fail('changed-evidence');m.set(r.occurrenceId,{r,sig});}return m;}
// Exact date/time resolving delegated to existing booking local-time.ts, no duplicate DST logic.
function resolve(v,zone,policy,resolver){
  const [y,m,d,h,min]=v.split(/[-T:]/).map(Number),r=resolver(y,m,d,h,min,zone);
  if(r.kind==='nonexistent')return {dueAt:null,state:policy.gap==='skip'?'skipped-gap':'review-gap'};
  if(r.kind==='ambiguous'&&policy.fold==='review')return {dueAt:null,state:'review-fold'};
  if(!['exact','ambiguous'].includes(r.kind))fail('resolver');
  const at=(r.kind==='exact'?r.instant:r.earlier).getTime();if(!Number.isSafeInteger(at))fail('resolver');return {dueAt:at,state:'candidate'};
}
export function planRecurrence(context,input,{isPlaceTimezone,resolveLocalTime}){
  record(context,scopeKeys);if(!id(context.company)||!id(context.series)||!int(context.version,1,2147483647))fail('scope');
  record(input,['schedule','window','exceptions','receipts','availability']);const s=input.schedule;
  scoped(s,['anchor','at','zone','frequency','interval','count','endDate','shortMonth','gap','fold','paused'],context);
  const anchor=date(s.anchor);const end=s.endDate===null?null:date(s.endDate);
  if(!time(s.at)||typeof s.zone!=='string'||s.zone.length>64||!isPlaceTimezone(s.zone)||!['daily','weekly','monthly'].includes(s.frequency)||!int(s.interval,1,31)||!int(s.count,1,MAX_COUNT)||!['clamp','skip'].includes(s.shortMonth)||!['skip','review'].includes(s.gap)||!['earlier','review'].includes(s.fold)||typeof s.paused!=='boolean'||(end!==null&&end<anchor))fail('schedule');
  record(input.window,['from','through','now']);const from=date(input.window.from),through=date(input.window.through),now=input.window.now;
  if(through<from||through-from>30*DAY||!int(now,0,Date.UTC(9999,11,31)))fail('window');
  const occurrences=new Map();
  for(let n=0;n<s.count;n++){
    const original=originalAt(s,anchor,n);if(original===null)continue;
    if(end!==null&&date(original.slice(0,10))>end)break;
    occurrences.set(key(s,original),{original,sequence:n+1});
  }
  const checkId=r=>{if(typeof r.occurrenceId!=='string'||!occurrences.has(r.occurrenceId))fail('occurrence');};
  const exceptions=unique(input.exceptions,r=>{scoped(r,['occurrenceId','kind','target'],s);checkId(r);if(r.kind==='cancel'){if(r.target!==null)fail('exception');}else if(r.kind==='move'){local(r.target);const target=date(r.target.slice(0,10));if(target<anchor||(end!==null&&target>end))fail('exception');}else fail('exception');});
  const receipts=unique(input.receipts,r=>{scoped(r,['occurrenceId','effectiveLocal','dueAt','state'],s);checkId(r);local(r.effectiveLocal);if(!int(r.dueAt,0,Date.UTC(9999,11,31))||!['recorded','uncertain'].includes(r.state)||r.dueAt>now)fail('receipt');});
  const availability=unique(input.availability,r=>{scoped(r,['occurrenceId','effectiveLocal','dueAt','state'],s);checkId(r);local(r.effectiveLocal);if(!int(r.dueAt,0,Date.UTC(9999,11,31))||!['available','conflict','unknown'].includes(r.state))fail('availability');});
  const targets=new Map();const effective=[];
  for(const [occurrenceId,o] of occurrences){const ex=exceptions.get(occurrenceId)?.r;const target=ex?.kind==='move'?ex.target:o.original;const cancelled=ex?.kind==='cancel';if(!cancelled)targets.set(target,(targets.get(target)??0)+1);effective.push({...o,occurrenceId,target,cancelled});}
  const results=[];
  for(const o of effective){const day=date(o.target.slice(0,10));if(day<from||day>through)continue;
    const out={occurrenceId:o.occurrenceId,sequence:o.sequence,originalLocal:o.original,effectiveLocal:o.target,version:s.version,dueAt:null,state:'cancelled',requiresCanonicalRecheck:true};
    const receipt=receipts.get(o.occurrenceId)?.r;
    if(o.cancelled){if(receipt)out.state='reconcile';results.push(out);continue;}
    const r=resolve(o.target,s.zone,s,resolveLocalTime);Object.assign(out,r);
    if(receipt){out.state=receipt.state==='recorded'&&receipt.effectiveLocal===o.target&&receipt.dueAt===r.dueAt?'recorded':'reconcile';}
    else if(s.paused)out.state='paused';
    else if(targets.get(o.target)>1)out.state='review-collision';
    else if(r.state==='candidate'){
      const a=availability.get(o.occurrenceId)?.r;
      out.state=r.dueAt<=now?'review-catch-up':!a||a.effectiveLocal!==o.target||a.dueAt!==r.dueAt||a.state==='unknown'?'review-availability':a.state==='conflict'?'review-conflict':'proposal';
    }
    results.push(out);
  }
  return results.sort((a,b)=>compare(a.effectiveLocal,b.effectiveLocal)||compare(a.occurrenceId,b.occurrenceId));
}
