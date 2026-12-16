// #869 isolated reference. Trusted JSON projection only; no mutation authority.
import {createHash} from 'node:crypto';
const stages = ['discovered','qualified','contact eligible','offer sent','engaged','interested','booking pending','booked','completed','paid conversion','retained'];
const terminal = new Set(['decline','opt-out','expiry','failure','escalation','retained']);
const transitions = new Map(stages.slice(0,-1).map((s,i)=>[s,stages[i+1]]));
const known = s => stages.includes(s) || terminal.has(s);
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const integer = v => Number.isSafeInteger(v) && v >= 0;
const fields = (v, names) => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype && Reflect.ownKeys(v).length === names.length && names.every(k => {const d=Object.getOwnPropertyDescriptor(v,k);return d?.enumerable && Object.hasOwn(d,'value');});
const hash = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const verdict = (status,reason,extra={}) => ({status,reason,...extra});
// #779 prospect states, not legacy CRM authority. Unsupported historical names abstain.
// #781 supplies verified response events, #196 owns durable event/receipt storage.
// Ordinary data records and intrinsic Map receipts only. The caller owns verified
// receipt projection; arbitrary Proxy records and compromised realms are out of scope.
export function evaluateLeadEvidence(input) {
  const required = ['context','current','event'];
  if (!fields(input, required) && !fields(input, [...required,'receipts'])) return verdict('abstain','invalid-context');
  const {context,current,event,receipts = new Map()} = input;
  if (!fields(context,['companyId','prospectId','campaignId','actorId']) || !Object.values(context).every(id)) return verdict('abstain','invalid-context');
  try {
    if (Object.getPrototypeOf(receipts) !== Map.prototype || Reflect.ownKeys(receipts).length) return verdict('abstain','invalid-context');
    Map.prototype.has.call(receipts, '');
  } catch { return verdict('abstain','invalid-context'); }
  if (!fields(current,['companyId','prospectId','campaignId','state','revision','lastSequence']) || !fields(event,['companyId','prospectId','campaignId','eventId','evidenceId','actorId','from','target','expectedRevision','sequence'])) return verdict('abstain','incomplete-provenance');
  for (const k of ['companyId','prospectId','campaignId']) if (current[k] !== context[k] || event[k] !== context[k]) return verdict('deny','scope-mismatch');
  if (event.actorId !== context.actorId) return verdict('deny','actor-mismatch');
  if (![event.eventId,event.evidenceId].every(id) || ![current.revision,current.lastSequence,event.expectedRevision,event.sequence].every(integer)) return verdict('abstain','invalid-evidence');
  if (![current.state,event.from,event.target].every(known)) return verdict('abstain','unsupported-state');
  const operationKey=hash([context.companyId,event.eventId]);
  const inputDigest=hash([event.companyId,event.prospectId,event.campaignId,event.eventId,event.evidenceId,event.actorId,event.from,event.target,event.expectedRevision,event.sequence]);
  if (Map.prototype.has.call(receipts,operationKey)) return Map.prototype.get.call(receipts,operationKey) === inputDigest ? verdict('replay','exact-receipt',{operationKey,inputDigest}) : verdict('deny','operation-conflict');
  if (current.revision !== event.expectedRevision || current.state !== event.from || event.sequence <= current.lastSequence) return verdict('deny','stale-or-reordered');
  if (event.target === current.state) return verdict('noop','same-state',{operationKey,inputDigest});
  if (terminal.has(current.state)) return verdict('deny','terminal-regression');
  if (transitions.get(current.state) !== event.target && !(terminal.has(event.target) && event.target !== 'retained')) return verdict('deny','unsupported-transition');
  return verdict('propose','eligible-transition',{operationKey,inputDigest,from:current.state,target:event.target,expectedRevision:current.revision,requiresCanonicalRecheck:true});
}
