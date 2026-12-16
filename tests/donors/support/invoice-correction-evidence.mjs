// #877 isolated reference: detached canonical projections only, no authority or financial effects.
const MAX = 2147483647;
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const money = v => Number.isSafeInteger(v) && v >= 0 && v <= MAX;
const positive = v => money(v) && v > 0;
const scopeKeys = ['companyId', 'invoiceId', 'revision', 'currency'];
const fail = code => { throw new RangeError(code); };
function record(v, keys) {
  if (!v || Object.getPrototypeOf(v) !== Object.prototype) fail('shape');
  const d = Object.getOwnPropertyDescriptors(v);
  if (Reflect.ownKeys(d).length !== keys.length || !keys.every(k => d[k]?.enumerable && Object.hasOwn(d[k], 'value'))) fail('shape');
}
function list(v, max = 1000) {
  if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype || v.length > max || Reflect.ownKeys(v).length !== v.length + 1) fail('array');
  const copy = [];
  for (let i = 0; i < v.length; i++) {
    const d = Object.getOwnPropertyDescriptor(v, String(i));
    if (!d?.enumerable || !Object.hasOwn(d, 'value')) fail('array');
    copy.push(d.value);
  }
  return copy;
}
function scoped(v, fields, context) {
  record(v, [...scopeKeys, ...fields]);
  if (scopeKeys.some(k => v[k] !== context[k])) fail('scope-or-revision');
}
function add(a, b) { const n = a + b; if (!money(n)) fail('amount-overflow'); return n; }
const statusValid = (s, paid, total) => (['draft', 'void'].includes(s) && paid === 0) ||
  (s === 'sent' && paid === 0 && total > 0) || (s === 'partial' && paid > 0 && paid < total) ||
  (s === 'overdue' && paid < total) || (s === 'paid' && paid === total);
const actions = ['draft_cancel', 'void', 'credit_note', 'reissue', 'refund', 'reminder_review'];
// The eventual canonical adapter, not this fixture, verifies source references and permissions.
export function assessInvoiceCorrection(context, input) {
  record(context, [...scopeKeys, 'actorId', 'reviewTools']);
  if (!id(context.companyId) || !id(context.invoiceId) || !id(context.actorId) || !positive(context.revision) || typeof context.currency !== 'string' || !/^[A-Z]{3}$/.test(context.currency)) fail('context');
  const tools = list(context.reviewTools, 3);
  if (tools.some(x => !['draft_cancel', 'void', 'reminder_review'].includes(x)) || new Set(tools).size !== tools.length) fail('tools');
  record(input, ['invoice', 'receipts', 'credits', 'ledgerComplete', 'creditsComplete', 'replacement', 'request']);
  const i = input.invoice;
  scoped(i, ['status', 'totalMinor', 'paidMinor', 'disputeOpen'], context);
  if (!money(i.totalMinor) || !money(i.paidMinor) || i.paidMinor > i.totalMinor || !statusValid(i.status, i.paidMinor, i.totalMinor) || typeof i.disputeOpen !== 'boolean' || typeof input.ledgerComplete !== 'boolean' || typeof input.creditsComplete !== 'boolean') fail('invoice');
  const receipts = new Map(), sources = new Set(), classifications = [];
  let settled = 0, ambiguous = false, conflict = false;
  for (const r of list(input.receipts)) {
    scoped(r, ['receiptId', 'sourceRef', 'status', 'amountMinor'], context);
    if (!id(r.receiptId) || !id(r.sourceRef) || !positive(r.amountMinor) || !['settled', 'pending', 'uncertain', 'failed'].includes(r.status)) fail('receipt');
    const signature = JSON.stringify([r.sourceRef, r.status, r.amountMinor]);
    if (receipts.has(r.receiptId)) {
      const same = receipts.get(r.receiptId) === signature;
      classifications.push({receiptId:r.receiptId, status:same ? 'duplicate' : 'conflict'});
      if (!same) conflict = true;
      continue;
    }
    receipts.set(r.receiptId, signature);
    if (sources.has(r.sourceRef)) { conflict = true; classifications.push({receiptId:r.receiptId, status:'source-conflict'}); continue; }
    sources.add(r.sourceRef);
    classifications.push({receiptId:r.receiptId, status:r.status});
    if (r.status === 'settled') settled = add(settled, r.amountMinor);
    if (r.status === 'pending' || r.status === 'uncertain') ambiguous = true;
  }
  const credits = new Map(); let reserved = 0, creditConflict = false;
  for (const c of list(input.credits)) {
    scoped(c, ['creditId', 'status', 'amountMinor'], context);
    if (!id(c.creditId) || !positive(c.amountMinor) || !['approved', 'pending', 'cancelled', 'uncertain'].includes(c.status)) fail('credit');
    const signature = JSON.stringify([c.status,c.amountMinor]);
    if (credits.has(c.creditId)) { if (credits.get(c.creditId) !== signature) creditConflict = true; continue; }
    credits.set(c.creditId, signature);
    if (c.status !== 'cancelled') reserved = add(reserved,c.amountMinor);
    if (c.status === 'uncertain') creditConflict = true;
  }
  if (reserved > i.totalMinor) creditConflict = true;
  const balance = {canonicalPaidMinor:i.paidMinor, canonicalOutstandingMinor:i.totalMinor-i.paidMinor,
    observedSettledMinor:input.ledgerComplete && !conflict && !ambiguous ? settled : null,
    creditAvailableMinor:input.creditsComplete && !creditConflict ? i.totalMinor-reserved : null};
  const result = (status, reason, proposal = null) => ({status,reason,balance,classifications,proposal,requiresCanonicalRecheck:true});
  const request = input.request;
  if (request !== null) {
    scoped(request, ['actorId','action','reasonCode','creditMinor','replacementQuoteId','replacementVersion','replacementMinor'], context);
    if (request.actorId !== context.actorId || !actions.includes(request.action) || !id(request.reasonCode)) fail('request');
    if (request.action === 'credit_note' || request.action === 'refund') {
      if (!positive(request.creditMinor)) fail('request-amount');
    } else if (request.creditMinor !== null) fail('request-amount');
    if (request.action === 'reissue') {
      if (!id(request.replacementQuoteId) || !positive(request.replacementVersion) || !money(request.replacementMinor)) fail('replacement');
    } else if (request.replacementQuoteId !== null || request.replacementVersion !== null || request.replacementMinor !== null) fail('replacement');
  }
  const replacement = input.replacement;
  if (replacement !== null) {
    scoped(replacement, ['quoteId','quoteVersion','totalMinor'], context);
    if (!id(replacement.quoteId) || !positive(replacement.quoteVersion) || !money(replacement.totalMinor)) fail('replacement');
  }
  if (!input.ledgerComplete || ambiguous || conflict || settled !== i.paidMinor || settled > i.totalMinor) return result('reconcile','receipt-evidence');
  if (!input.creditsComplete || creditConflict) return result('reconcile','credit-evidence');
  if (i.disputeOpen) return result('blocked','open-dispute');
  if (request === null) return result('observed','canonical-balance-matched');
  const action = request.action;
  if (action === 'credit_note' || action === 'refund') {
    if (request.creditMinor > balance.creditAvailableMinor || (action === 'refund' && request.creditMinor > i.paidMinor)) return result('blocked','amount-exceeds-eligible');
    return result('blocked','unsupported-action');
  }
  if (action === 'reissue') {
    if (!replacement || replacement.quoteId !== request.replacementQuoteId || replacement.quoteVersion !== request.replacementVersion || replacement.totalMinor !== request.replacementMinor) return result('blocked','replacement-evidence-mismatch');
    return result('blocked','unsupported-action');
  }
  if (action === 'draft_cancel' && i.status !== 'draft') return result('blocked','not-draft');
  if (action === 'void' && (i.status === 'paid' || i.paidMinor !== 0 || i.status === 'void')) return result('blocked','not-voidable');
  if (action === 'reminder_review' && (i.status !== 'overdue' || balance.canonicalOutstandingMinor === 0)) return result('blocked','not-overdue');
  if (reserved !== 0) return result('blocked','existing-credit-review');
  if (!tools.includes(action)) return result('blocked','missing-review-tool');
  return result('review','approval-required',{action,actorId:context.actorId,invoiceId:context.invoiceId,revision:context.revision,reasonCode:request.reasonCode,requiresApproval:true});
}
