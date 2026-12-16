// #882 isolated reference: trusted detached JSON projections only, never send authority.
import { createHash } from 'node:crypto';
const id = x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(x);
const revision = x => Number.isSafeInteger(x) && x > 0;
const money = x => Number.isSafeInteger(x) && x >= 0;
const record = (x, keys) => x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype && Reflect.ownKeys(x).length === keys.length && keys.every(k => { const d = Object.getOwnPropertyDescriptor(x,k); return d?.enumerable === true && Object.hasOwn(d,'value'); });
const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const routes = ['safety','privacy','property-damage','payment','service'];
const scopeKeys = ['company','caseId','thread','customer','job','invoice','receipt','revision'];
const scope = x => record(x,scopeKeys) && scopeKeys.slice(0,4).every(k=>id(x[k])) && ['job','invoice','receipt'].every(k=>x[k]===null||id(x[k])) && revision(x.revision);
function list(x, max, check) {
  if (!Array.isArray(x) || Object.getPrototypeOf(x)!==Array.prototype || x.length>max || Reflect.ownKeys(x).length!==x.length+1) return null;
  const out=[];
  for(let i=0;i<x.length;i++){const d=Object.getOwnPropertyDescriptor(x,String(i));if(d?.enumerable!==true||!Object.hasOwn(d,'value')||!check(d.value))return null;out.push(d.value);}
  return out;
}
const stop = reason => ({status:'clarify',reason,routes:[],statements:[],reviewInvitation:null});
const linked = (f,s,field) => f.company===s.company && f.customer===s.customer && f.id===s[field] && s[field]!==null && f.revision===s.revision && id(f.source);
export function assessCare(s,e,prior=null){
  if(!scope(s)||!record(e,['scope','allegations','job','invoice','receipt','contact','sentiment'])||!scope(e.scope)||!scopeKeys.every(k=>e.scope[k]===s[k]))return stop('invalid-or-foreign-scope');
  const allegations=list(e.allegations,20,a=>record(a,['kind','state','source'])&&routes.includes(a.kind)&&['reported','verified','resolved'].includes(a.state)&&id(a.source));
  if(allegations===null||![null,'positive','neutral','negative'].includes(e.sentiment))return stop('invalid-evidence');
  const routeList=routes.filter(k=>allegations.some(a=>a.kind===k&&a.state!=='resolved'));
  const statements=[];const problems=[];
  let completed=false;
  if(e.job!==null){const j=e.job;if(!record(j,['company','customer','id','revision','source','state'])||!linked(j,s,'job')||!['parent-completed','visit-completed','open','closed'].includes(j.state))problems.push('invalid-job-proof');else if(j.state==='parent-completed'){completed=true;statements.push({kind:'job-completed',id:j.id,source:j.source});}}
  if(e.invoice!==null){const i=e.invoice;if(!record(i,['company','customer','id','revision','source','totalMinor','paidMinor','currency'])||!linked(i,s,'invoice')||!money(i.totalMinor)||!money(i.paidMinor)||i.paidMinor>i.totalMinor||typeof i.currency!=='string'||!/^[A-Z]{3}$/.test(i.currency))problems.push('invalid-invoice-proof');else statements.push({kind:'invoice-balance',id:i.id,source:i.source,minor:i.totalMinor-i.paidMinor,currency:i.currency});}
  if(e.receipt!==null){const r=e.receipt;if(!record(r,['company','thread','revision','id','source','state'])||r.company!==s.company||r.thread!==s.thread||r.revision!==s.revision||!id(r.id)||r.id!==s.receipt||!id(r.source)||!['confirmed','pending'].includes(r.state))problems.push('invalid-receipt-proof');else if(r.state==='confirmed')statements.push({kind:'message-recorded',id:r.id,source:r.source});}
  const c=e.contact;
  const contactValid=record(c,['company','customer','revision','source','consent','eligible','frequencyAllowed'])&&c.company===s.company&&c.customer===s.customer&&c.revision===s.revision&&id(c.source)&&[true,false,null].includes(c.consent)&&[true,false,null].includes(c.eligible)&&[true,false,null].includes(c.frequencyAllowed);
  if(!contactValid)problems.push('invalid-contact-proof');
  if(allegations.some((a,i)=>allegations.slice(i+1).some(b=>a.source===b.source&&(a.kind!==b.kind||a.state!==b.state))))problems.push('contradictory-allegation');
  if(problems.length)return {...stop(problems[0]),status:routeList.length?'human-review':'clarify',routes:routeList};
  const operationKey=hash([s.company,s.caseId,'care-evidence-v1']);
  // Fixed ordered primitives only; never serialize caller objects or methods.
  const inputDigest=hash([scopeKeys.map(k=>s[k]),allegations.map(a=>[a.kind,a.state,a.source]),e.job===null?null:[e.job.state,e.job.source],e.invoice===null?null:[e.invoice.totalMinor,e.invoice.paidMinor,e.invoice.currency,e.invoice.source],e.receipt===null?null:[e.receipt.state,e.receipt.source],routeList,[c.source,c.consent,c.eligible,c.frequencyAllowed],e.sentiment]);
  if(prior!==null){if(!record(prior,['operationKey','inputDigest'])||prior.operationKey!==operationKey||prior.inputDigest!==inputDigest)return {...stop('receipt-conflict'),routes:routeList};return {...stop('duplicate'),status:'duplicate',routes:routeList,operationKey,inputDigest};}
  const reviewInvitation=completed&&problems.length===0&&contactValid&&c.consent===true&&c.eligible===true&&c.frequencyAllowed===true?{kind:'neutral-review-invitation',requiresPresendGate:true,effectKey:hash([s.company,s.customer,s.job,'neutral-review-v1'])}:null;
  return {status:routeList.length?'human-review':problems.length?'clarify':'proposal',reason:problems[0]??null,routes:routeList,statements:problems.length?[]:statements,reviewInvitation,operationKey,inputDigest};
}
