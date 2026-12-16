// #876: preparation reference only. The caller must supply a canonical, detached JSON pricing projection.
// No quote creation, tax advice, payments, database or provider calls. All amounts are minor units.
const MAX = 2147483647n;
const token = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const whole = (v, max = Number(MAX)) => Number.isSafeInteger(v) && v >= 0 && v <= max;
const currency = v => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
const fail = () => { throw new RangeError('Invalid or out-of-range pricing evidence'); };
function record(v, keys) {
  if (!v || Object.getPrototypeOf(v) !== Object.prototype) fail();
  const d = Object.getOwnPropertyDescriptors(v);
  if (Reflect.ownKeys(d).length !== keys.length || !keys.every(k => d[k]?.enumerable && Object.hasOwn(d[k], 'value'))) fail();
}
function array(v, max) {
  if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype || v.length > max || v.length === 0) fail();
  const d = Object.getOwnPropertyDescriptors(v);
  if (Reflect.ownKeys(d).length !== v.length + 1) fail();
  const out = [];
  for (let i = 0; i < v.length; i++) {
    if (!d[i]?.enumerable || !Object.hasOwn(d[i], 'value')) fail();
    out.push(d[i].value);
  }
  return out;
}
const minor = v => { if (v < 0n || v > MAX) fail(); return v; };
const halfUp = (a, b) => (a * BigInt(b) + 5000n) / 10000n;
// Explicit exclusive tax. Quote-wide discount allocated over discounted lines by largest remainder;
// ties are resolved by opaque line ID. No fractional quantities, inclusive tax, or inferred rates.
export function calculateMultiline(context, projection) {
  record(context, ['companyId', 'currency', 'pricingVersion']);
  record(projection, ['companyId', 'currency', 'pricingVersion', 'prices', 'lines', 'discountBps']);
  if (!token(context.companyId) || !currency(context.currency) || !token(context.pricingVersion) || projection.companyId !== context.companyId || projection.currency !== context.currency || projection.pricingVersion !== context.pricingVersion || !whole(projection.discountBps, 10000)) fail();
  const prices = new Map();
  for (const p of array(projection.prices, 200)) {
    record(p, ['ref', 'companyId', 'currency', 'version', 'unitMinor', 'taxMode', 'taxBps']);
    if (!token(p.ref) || prices.has(p.ref) || p.companyId !== context.companyId || p.currency !== context.currency || p.version !== context.pricingVersion || !whole(p.unitMinor) || !['exclusive', 'exempt'].includes(p.taxMode) || !whole(p.taxBps, 10000) || (p.taxMode === 'exempt' && p.taxBps !== 0)) fail();
    prices.set(p.ref, p);
  }
  const seen = new Set(); let gross = 0n, net = 0n;
  const rows = array(projection.lines, 200).map(l => {
    record(l, ['id', 'priceRef', 'quantity', 'discountBps']);
    if (!token(l.id) || seen.has(l.id) || !token(l.priceRef) || !prices.has(l.priceRef) || !whole(l.quantity, 1000000) || l.quantity === 0 || !whole(l.discountBps, 10000)) fail();
    seen.add(l.id);
    const p = prices.get(l.priceRef), base = minor(BigInt(p.unitMinor) * BigInt(l.quantity));
    const discount = halfUp(base, l.discountBps), amount = base - discount;
    gross = minor(gross + base); net = minor(net + amount);
    return {id: l.id, base, discount, amount, taxBps: p.taxBps, allocation: 0n, remainder: 0n};
  });
  const quoteDiscount = halfUp(net, projection.discountBps);
  if (net > 0n) {
    let leftover = quoteDiscount;
    for (const r of rows) { const product = quoteDiscount * r.amount; r.allocation = product / net; r.remainder = product % net; leftover -= r.allocation; }
    const order = [...rows].sort((a, b) => a.remainder === b.remainder ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.remainder > b.remainder ? -1 : 1);
    for (const r of order) { if (leftover === 0n) break; r.allocation += 1n; leftover -= 1n; }
  }
  let tax = 0n;
  const lines = rows.map(r => {
    const subtotal = r.amount - r.allocation, lineTax = halfUp(subtotal, r.taxBps);
    tax = minor(tax + lineTax);
    return {id:r.id, grossMinor:Number(r.base), lineDiscountMinor:Number(r.discount), quoteDiscountMinor:Number(r.allocation), subtotalMinor:Number(subtotal), taxMinor:Number(lineTax), totalMinor:Number(minor(subtotal + lineTax))};
  });
  const subtotal = net - quoteDiscount;
  return {currency: context.currency, grossMinor:Number(gross), discountMinor:Number(gross - subtotal), subtotalMinor:Number(subtotal), taxMinor:Number(tax), totalMinor:Number(minor(subtotal + tax)), lines};
}
