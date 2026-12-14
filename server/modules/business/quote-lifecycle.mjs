// Original Supercharged implementation; lifecycle semantics from Sorted inventory #644.
// Call only with records loaded in an authorized tenant transaction. Persist transitions
// under a row lock (or equivalent compare-and-set); this module performs no writes.
const statuses = new Set(['draft', 'sent', 'approved', 'declined', 'expired']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX = 2147483647;

function record(companyId, quote) {
  if (typeof companyId !== 'string' || !UUID.test(companyId) || !quote ||
      quote.companyId !== companyId || typeof quote.id !== 'string' || !UUID.test(quote.id)) {
    throw new Error('Quote unavailable');
  }
  if (!statuses.has(quote.status)) throw new Error('Invalid quote status');
}
function instant(value) {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw new TypeError('Invalid timestamp');
  return value.getTime();
}
export function validateQuoteTotals({ subtotalCents, taxCents, totalCents }) {
  if (![subtotalCents, taxCents, totalCents].every(n => Number.isSafeInteger(n) && n >= 0 && n <= MAX) ||
      subtotalCents + taxCents !== totalCents) throw new RangeError('Invalid quote totals');
}
export function assertQuoteEditable(companyId, quote) {
  record(companyId, quote);
  if (quote.status !== 'draft') throw new Error('Sent or finalized quote is immutable');
}
export function planQuoteTransition(companyId, quote, next, now) {
  record(companyId, quote);
  const time = instant(now);
  if (!statuses.has(next)) throw new Error('Invalid quote status');
  if (next === quote.status) return null; // no-op, never repeat side effects
  const deadline = quote.expiresAt == null ? null : instant(quote.expiresAt);
  if (quote.status === 'draft' && next === 'sent') {
    validateQuoteTotals(quote);
    if (deadline !== null && deadline <= time) throw new Error('Quote already expired');
    return Object.freeze({ status: next, sentAt: new Date(time) });
  }
  if (quote.status === 'sent') {
    if (next === 'expired' && deadline !== null && time >= deadline) return Object.freeze({ status: next });
    if (next === 'approved' || next === 'declined') {
      if (deadline !== null && time >= deadline) throw new Error('Quote already expired');
      validateQuoteTotals(quote);
      return Object.freeze({ status: next });
    }
  }
  throw new Error('Invalid quote transition');
}
export function planApprovedQuoteJob(companyId, quote) {
  record(companyId, quote);
  if (quote.status !== 'approved') throw new Error('Quote must be approved');
  validateQuoteTotals(quote);
  if (quote.workOrderId != null) {
    if (typeof quote.workOrderId !== 'string' || !UUID.test(quote.workOrderId)) throw new Error('Invalid work order link');
    return Object.freeze({ action: 'existing', workOrderId: quote.workOrderId });
  }
  if (typeof quote.clientId !== 'string' || !UUID.test(quote.clientId) ||
      (quote.propertyId != null && (typeof quote.propertyId !== 'string' || !UUID.test(quote.propertyId)))) {
    throw new Error('Invalid customer or property link');
  }
  // Caller verifies FK ownership and creates + links exactly once in one transaction.
  return Object.freeze({ action: 'create', companyId, clientId: quote.clientId,
    propertyId: quote.propertyId ?? null, totalCents: quote.totalCents, status: 'draft' });
}
