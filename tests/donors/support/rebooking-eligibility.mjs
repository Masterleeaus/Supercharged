// #868: synthetic reference only. No production imports, effects or authority.
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const time = v => Number.isSafeInteger(v) && v >= 0;
const types = new Set(['service.completed', 'invoice.paid', 'complaint.resolved']);
const keys = ['companyId','customerId','serviceId','recordId','revision','eventId','type','observedAt'];
const factsKeys = ['companyId','customerId','serviceId','revision','observedAt','completed','consent','optOut','activeBooking','openComplaint','recovery','closed','legalHold'];
const closed = (x, fields) => x !== null && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === fields.length && fields.every(k => Object.hasOwn(x,k));
const scope = (...parts) => JSON.stringify(parts);
const result = (status, reason, extra = {}) => ({status, reason, ...extra});
// Caller must project canonical verified data and maintain durable dedupe externally.
export function evaluateRebooking({companyId, now, maxAgeMs, event, facts, seenEvents = new Map(), seenOpportunities = new Set()}) {
  if (!id(companyId) || !time(now) || !time(maxAgeMs) || maxAgeMs === 0 || !(seenEvents instanceof Map) || !(seenOpportunities instanceof Set)) return result('abstain','invalid-context');
  if (!closed(event,keys) || !closed(facts,factsKeys)) return result('abstain','missing-evidence');
  if (event.companyId !== companyId || facts.companyId !== companyId) return result('deny','tenant-mismatch');
  if (![event.customerId,event.serviceId,event.recordId,event.eventId].every(id) || !types.has(event.type) || !time(event.revision) || !time(facts.revision) || !time(event.observedAt) || !time(facts.observedAt)) return result('abstain','invalid-evidence');
  if (event.customerId !== facts.customerId || event.serviceId !== facts.serviceId) return result('deny','scope-mismatch');
  if (event.revision > facts.revision || event.observedAt > facts.observedAt || facts.observedAt > now || now - facts.observedAt > maxAgeMs || now - event.observedAt > maxAgeMs) return result('abstain','stale-evidence');
  const eventKey = scope(companyId,event.eventId);
  const fingerprint = scope(...keys.map(k => event[k]));
  if (seenEvents.has(eventKey)) return seenEvents.get(eventKey) === fingerprint ? result('suppress','event-replay') : result('deny','event-conflict');
  const flags = ['completed','consent','optOut','activeBooking','openComplaint','recovery','closed','legalHold'];
  if (!flags.every(k => typeof facts[k] === 'boolean')) return result('abstain','unknown-eligibility');
  if (!facts.completed) return result('suppress','service-not-completed');
  if (!facts.consent || facts.optOut) return result('suppress','consent-unavailable');
  for (const flag of ['activeBooking','openComplaint','recovery','closed','legalHold']) if (facts[flag]) return result('suppress',flag);
  const opportunityKey = scope(companyId,event.customerId,event.serviceId);
  if (seenOpportunities.has(opportunityKey)) return result('suppress','existing-opportunity');
  return result('recommend','eligible',{eventKey,fingerprint,opportunityKey,revision:facts.revision,requiresCanonicalRecheck:true});
}
