// Isolated behavioural reference for #870; never an execution or consent authority.
import { createHash } from 'node:crypto';
const intents = new Map([['please book', 'book'], ['i would like to book', 'book'], ['please send a quote', 'quote'], ['i would like a quote', 'quote'], ['please call me back', 'callback'], ['not urgent', 'unknown'], ['no rush', 'unknown']]);
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const rev = v => Number.isSafeInteger(v) && v > 0;
const closed = (v, keys) => v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype && Reflect.ownKeys(v).length === keys.length && keys.every(k => Object.hasOwn(v,k) && Object.getOwnPropertyDescriptor(v,k).get === undefined && Object.getOwnPropertyDescriptor(v,k).set === undefined);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const abstain = reason => ({ status: 'clarify', reasons: [reason], proposal: null });
// Context must be assembled by the eventual canonical signed-event adapter, not a caller.
export function qualifyCall(context, evidence, prior = null) {
  if (!closed(context,['companyId','evidenceId','revision','allowedServices']) || !id(context.companyId) || !id(context.evidenceId) || !rev(context.revision) || !Array.isArray(context.allowedServices) || context.allowedServices.length > 100 || !context.allowedServices.every(id)) return abstain('invalid-context');
  if (!closed(evidence,['companyId','evidenceId','revision','excerpt','intent','serviceId','consent']) || !id(evidence.companyId) || !id(evidence.evidenceId) || !rev(evidence.revision) || typeof evidence.excerpt !== 'string' || evidence.excerpt.length > 1000 || ![null,'book','quote','callback'].includes(evidence.intent) || !(evidence.serviceId === null || id(evidence.serviceId)) || ![null,true,false].includes(evidence.consent)) return abstain('invalid-evidence');
  if (evidence.companyId !== context.companyId || evidence.evidenceId !== context.evidenceId) return abstain('scope-mismatch');
  if (evidence.revision !== context.revision) return abstain('stale-revision');
  const operationKey = hash([context.companyId,context.evidenceId,'call-qualification-v1']);
  const inputDigest = hash([evidence.revision,evidence.excerpt,evidence.intent,evidence.serviceId,evidence.consent,[...new Set(context.allowedServices)].sort()]);
  if (prior !== null) {
    if (!closed(prior,['operationKey','inputDigest']) || typeof prior.operationKey !== 'string' || typeof prior.inputDigest !== 'string' || prior.operationKey !== operationKey || prior.inputDigest !== inputDigest) return abstain('receipt-conflict');
    return { status:'duplicate', reasons:[], proposal:null, operationKey, inputDigest };
  }
  const phrase = evidence.excerpt.trim().toLowerCase().replace(/[.!?]$/, '');
  const observed = intents.get(phrase) ?? 'unknown';
  const reasons = [];
  // Deliberately abstain on open prose, negation, mixed intents, and contradictions.
  if (observed === 'unknown') reasons.push('ambiguous-intent');
  if (evidence.intent !== null && observed !== 'unknown' && observed !== evidence.intent) reasons.push('conflicting-intent');
  if (evidence.consent !== true) reasons.push(evidence.consent === false ? 'consent-denied' : 'consent-unknown');
  if (observed === 'book' || observed === 'quote') {
    if (evidence.serviceId === null) reasons.push('missing-service');
    else if (!context.allowedServices.includes(evidence.serviceId)) reasons.push('unsupported-service');
  }
  if (reasons.length) return {status:'clarify', reasons, proposal:null, operationKey,inputDigest};
  return {status:'proposed', reasons:[], proposal:{intent:observed,serviceId:observed === 'callback' ? null : evidence.serviceId, evidenceId:context.evidenceId,revision:context.revision,companyId:context.companyId},operationKey,inputDigest};
}
