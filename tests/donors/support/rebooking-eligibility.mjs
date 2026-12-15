// #868: synthetic reference only. No production imports, effects or authority.
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const time = v => Number.isSafeInteger(v) && v >= 0;
const types = new Set(['service.completed', 'invoice.paid', 'complaint.resolved']);
const keys = ['companyId','customerId','serviceId','recordId','revision','eventId','type','observedAt'];
const factsKeys = ['companyId','customerId','serviceId','revision','observedAt','completed','consent','optOut','activeBooking','openComplaint','recovery','closed','legalHold'];
// Detached ordinary records only; never invoke input accessors or custom methods.
// Proxies and a compromised JS realm are outside the trusted projection boundary.
function snapshot(value, required, optional = []) {
  if (value === null || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) return null;
  const allowed = new Set([...required, ...optional]);
  const own = Reflect.ownKeys(value);
  if (own.some(k => !allowed.has(k))) return null;
  const copy = Object.create(null);
  for (const key of own) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d?.enumerable || !Object.hasOwn(d, 'value')) return null;
    copy[key] = d.value;
  }
  return required.every(k => Object.hasOwn(copy, k)) ? copy : null;
}
const scope = (...parts) => JSON.stringify(parts);
const result = (status, reason, extra = {}) => ({status, reason, ...extra});
// Caller must project canonical verified data and maintain durable dedupe externally.
export function evaluateRebooking(input) {
  const context = snapshot(input, ['companyId','now','maxAgeMs','event','facts'], ['seenEvents','seenOpportunities']);
  if (!context) return result('abstain','invalid-context');
  const {companyId, now, maxAgeMs, seenEvents = new Map(), seenOpportunities = new Set()} = context;
  if (!id(companyId) || !time(now) || !time(maxAgeMs) || maxAgeMs === 0) return result('abstain','invalid-context');
  const event = snapshot(context.event, keys), facts = snapshot(context.facts, factsKeys);
  if (!event || !facts) return result('abstain','missing-evidence');
  // Intrinsic brand checks also reject fake collections and Proxy wrappers.
  try {
    if (Object.getPrototypeOf(seenEvents) !== Map.prototype || Object.getPrototypeOf(seenOpportunities) !== Set.prototype || Reflect.ownKeys(seenEvents).length || Reflect.ownKeys(seenOpportunities).length) return result('abstain','invalid-context');
    Map.prototype.has.call(seenEvents, '');
    Set.prototype.has.call(seenOpportunities, '');
  } catch { return result('abstain','invalid-context'); }
  if (event.companyId !== companyId || facts.companyId !== companyId) return result('deny','tenant-mismatch');
  if (![event.customerId,event.serviceId,event.recordId,event.eventId].every(id) || !types.has(event.type) || !time(event.revision) || !time(facts.revision) || !time(event.observedAt) || !time(facts.observedAt)) return result('abstain','invalid-evidence');
  if (event.customerId !== facts.customerId || event.serviceId !== facts.serviceId) return result('deny','scope-mismatch');
  if (event.revision > facts.revision || event.observedAt > facts.observedAt || facts.observedAt > now || now - facts.observedAt > maxAgeMs || now - event.observedAt > maxAgeMs) return result('abstain','stale-evidence');
  const eventKey = scope(companyId,event.eventId);
  const fingerprint = scope(...keys.map(k => event[k]));
  if (Map.prototype.has.call(seenEvents,eventKey)) return Map.prototype.get.call(seenEvents,eventKey) === fingerprint ? result('suppress','event-replay') : result('deny','event-conflict');
  const flags = ['completed','consent','optOut','activeBooking','openComplaint','recovery','closed','legalHold'];
  if (!flags.every(k => typeof facts[k] === 'boolean')) return result('abstain','unknown-eligibility');
  if (!facts.completed) return result('suppress','service-not-completed');
  if (!facts.consent || facts.optOut) return result('suppress','consent-unavailable');
  for (const flag of ['activeBooking','openComplaint','recovery','closed','legalHold']) if (facts[flag]) return result('suppress',flag);
  const opportunityKey = scope(companyId,event.customerId,event.serviceId);
  if (Set.prototype.has.call(seenOpportunities,opportunityKey)) return result('suppress','existing-opportunity');
  return result('recommend','eligible',{eventKey,fingerprint,opportunityKey,revision:facts.revision,requiresCanonicalRecheck:true});
}
