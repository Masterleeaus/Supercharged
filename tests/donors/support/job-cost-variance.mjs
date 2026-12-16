// #878 isolated reference only. Inputs are detached canonical read projections,
// not client assertions, authorization, tax evidence, or ledger authority.
const MAX = 2147483647;
const buckets = ['labour', 'materials', 'equipment', 'transport', 'overhead', 'other'];
const id = x => typeof x === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(x);
const int = (x, max = MAX) => Number.isSafeInteger(x) && x >= 0 && x <= max;
const fail = code => { throw new RangeError(code); };
function record(x, keys) {
  if (!x || Object.getPrototypeOf(x) !== Object.prototype || Reflect.ownKeys(x).length !== keys.length ||
      !keys.every(k => { const d = Object.getOwnPropertyDescriptor(x, k); return d?.enumerable && Object.hasOwn(d, 'value'); })) fail('shape');
}
function list(x) {
  if (!Array.isArray(x) || Object.getPrototypeOf(x) !== Array.prototype || x.length > 1000 || Reflect.ownKeys(x).length !== x.length + 1) fail('array');
  return Array.from({ length: x.length }, (_, i) => {
    const d = Object.getOwnPropertyDescriptor(x, String(i));
    if (!d?.enumerable || !Object.hasOwn(d, 'value')) fail('array');
    return d.value;
  });
}
function amount(x) { if (!int(x)) fail('amount'); return x; }
function add(a, b) { return amount(a + b); }
function moneyMap(x) { record(x, buckets); return Object.fromEntries(buckets.map(k => [k, x[k] === null ? null : amount(x[k])])); }
function sumKnown(x) { return x.includes(null) ? null : x.reduce(add, 0); }
const scopeKeys = ['company', 'job', 'jobRevision', 'currency', 'basis'];
function scoped(x, extra, s) {
  record(x, [...scopeKeys, ...extra]);
  if (scopeKeys.some(k => x[k] !== s[k])) fail('scope-or-revision');
}
function unique(rows, validate, keys) {
  const found = new Map();
  for (const row of list(rows)) {
    validate(row);
    const signature = JSON.stringify(keys.map(k => row[k]));
    if (found.has(row.id) && found.get(row.id).signature !== signature) fail('conflicting-id');
    if (!found.has(row.id)) found.set(row.id, { row, signature });
  }
  return [...found.values()].map(x => x.row);
}
const validId = x => { if (!id(x)) fail('id'); };
export function projectVariance(scope, input) {
  record(scope, [...scopeKeys, 'quoteId', 'quoteOption', 'quoteVersion']);
  validId(scope.quoteId); validId(scope.quoteOption);
  if (!int(scope.quoteVersion) || scope.quoteVersion === 0) fail('quote-scope');
  if (!id(scope.company) || !id(scope.job) || !int(scope.jobRevision) || scope.jobRevision === 0 ||
      typeof scope.currency !== 'string' || !/^[A-Z]{3}$/.test(scope.currency) || scope.basis !== 'ex-tax') fail('scope');
  record(input, ['quote', 'estimated', 'allowances', 'actualComplete', 'costs', 'variations', 'variationsComplete', 'billingComplete', 'invoices', 'receipts']);
  const q = input.quote;
  scoped(q, ['id', 'option', 'version', 'status', 'pricingMode', 'sold'], scope);
  validId(q.id); validId(q.option);
  if (q.id !== scope.quoteId || q.option !== scope.quoteOption || q.version !== scope.quoteVersion) fail('quote-scope');
  if (!int(q.version) || q.version === 0 || q.status !== 'approved' || !['fixed', 'hourly'].includes(q.pricingMode)) fail('quote');
  const soldBase = amount(q.sold), estimated = moneyMap(input.estimated), allowances = moneyMap(input.allowances);
  const covered = list(input.actualComplete);
  if (covered.some(k => !buckets.includes(k)) || new Set(covered).size !== covered.length ||
      typeof input.variationsComplete !== 'boolean' || typeof input.billingComplete !== 'boolean') fail('coverage');
  const costKeys = ['id', 'bucket', 'kind', 'amount', 'minutes', 'rate', 'status'];
  const costs = unique(input.costs, r => {
    scoped(r, costKeys, scope); validId(r.id);
    if (!buckets.includes(r.bucket) || r.status !== 'posted') fail('cost');
    if (r.kind === 'time') {
      if (r.bucket !== 'labour' || r.amount !== null || !int(r.minutes, 525600) || !int(r.rate)) fail('time');
    } else if (r.kind === 'amount') {
      if (r.minutes !== null || r.rate !== null) fail('cost'); amount(r.amount);
    } else fail('cost');
  }, costKeys);
  const partial = Object.fromEntries(buckets.map(k => [k, 0]));
  for (const r of costs) {
    const cents = r.kind === 'time' ? amount(Number((BigInt(r.minutes) * BigInt(r.rate) + 30n) / 60n)) : r.amount;
    partial[r.bucket] = add(partial[r.bucket], cents);
  }
  const actual = Object.fromEntries(buckets.map(k => [k, covered.includes(k) ? partial[k] : null]));
  const variationKeys = ['id', 'quote', 'quoteVersion', 'quoteOption', 'bucket', 'status', 'allowanceDelta', 'soldDelta'];
  const changes = unique(input.variations, r => {
    scoped(r, variationKeys, scope); validId(r.id);
    if (r.quote !== q.id || r.quoteVersion !== q.version || r.quoteOption !== q.option || !buckets.includes(r.bucket) || !['draft', 'approved', 'cancelled'].includes(r.status)) fail('variation');
    amount(r.allowanceDelta); amount(r.soldDelta);
  }, variationKeys);
  let sold = soldBase;
  const pending = Object.fromEntries(buckets.map(k => [k, 0]));
  for (const r of changes) {
    if (r.status === 'approved') {
      sold = add(sold, r.soldDelta);
      if (allowances[r.bucket] !== null) allowances[r.bucket] = add(allowances[r.bucket], r.allowanceDelta);
    } else if (r.status === 'draft') pending[r.bucket] = add(pending[r.bucket], r.allowanceDelta);
  }
  if (!input.variationsComplete) sold = null;
  // Canonical invoice statuses and amounts: subtotal is ex-tax; receipts are gross.
  // Never allocate receipt tax implicitly. A complete ledger must reconcile to paidCents.
  const issuedStates = ['sent', 'partial', 'overdue', 'paid'];
  const invoiceKeys = ['id', 'quoteId', 'status', 'subtotalCents', 'taxCents', 'totalCents', 'paidCents'];
  const invoices = unique(input.invoices, r => {
    scoped(r, invoiceKeys, scope); validId(r.id);
    if (r.quoteId !== q.id) fail('quote-scope');
    for (const k of ['subtotalCents', 'taxCents', 'totalCents', 'paidCents']) amount(r[k]);
    if (add(r.subtotalCents, r.taxCents) !== r.totalCents || r.paidCents > r.totalCents) fail('invoice-totals');
    const valid = (['draft', 'void'].includes(r.status) && r.paidCents === 0) ||
      (r.status === 'sent' && r.paidCents === 0 && r.totalCents > 0) ||
      (r.status === 'partial' && r.paidCents > 0 && r.paidCents < r.totalCents) ||
      (r.status === 'overdue' && r.paidCents < r.totalCents) ||
      (r.status === 'paid' && r.paidCents === r.totalCents);
    if (!valid) fail('invoice-status');
  }, invoiceKeys);
  const receiptKeys = ['id', 'invoice', 'status', 'amountGross'];
  const issued = new Map(invoices.filter(r => issuedStates.includes(r.status)).map(r => [r.id, r]));
  const receipts = unique(input.receipts, r => {
    scoped(r, receiptKeys, scope); validId(r.id); validId(r.invoice); amount(r.amountGross);
    if (!['settled', 'pending', 'uncertain'].includes(r.status) || !issued.has(r.invoice) || r.amountGross === 0) fail('receipt');
  }, receiptKeys);
  const balances = new Map();
  for (const r of receipts) if (r.status === 'settled') {
    const total = add(balances.get(r.invoice) ?? 0, r.amountGross);
    if (total > issued.get(r.invoice).totalCents) fail('overpayment'); balances.set(r.invoice, total);
  }
  const reconciled = input.billingComplete && receipts.every(r => r.status !== 'uncertain');
  if (reconciled && [...issued.values()].some(r => (balances.get(r.id) ?? 0) !== r.paidCents)) fail('receipt-balance-mismatch');
  const billedExTax = input.billingComplete ? [...issued.values()].reduce((n, r) => add(n, r.subtotalCents), 0) : null;
  const collectedGross = reconciled ? [...balances.values()].reduce(add, 0) : null;
  const estimatedTotal = sumKnown(Object.values(estimated)), actualTotal = sumKnown(Object.values(actual));
  const allowanceReview = buckets.map(bucket => {
    if (!input.variationsComplete || allowances[bucket] === null || actual[bucket] === null) return { bucket, covered: null, excess: null, uncovered: null, review: 'unknown' };
    const excess = Math.max(0, actual[bucket] - allowances[bucket]);
    const uncovered = Math.max(0, excess - pending[bucket]);
    return { bucket, covered: Math.min(actual[bucket], allowances[bucket]), excess, uncovered, review: uncovered ? 'propose-scope-review' : 'none' };
  });
  return { sold, billedExTax, collectedGross, estimated, actual, estimatedTotal, actualTotal,
    variance: estimatedTotal === null || actualTotal === null ? null : actualTotal - estimatedTotal,
    grossContribution: sold === null || actualTotal === null ? null : sold - actualTotal, allowanceReview };
}
