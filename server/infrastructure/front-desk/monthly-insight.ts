/** Bounded, aggregate-only Front Desk report summary. No model or customer records.
 * The wire contract intentionally permits fixed report categories only, not user text.
 * Counts are supplied by the authenticated WordPress site; not asserted as canonical
 * Supercharged records. Never infer suppressed cells, percentages or totals.
 */
const SOURCE = new Set(['web', 'phone', 'sms', 'email', 'walk_in', 'other']);
const CALL = new Set(['ringing', 'answered', 'missed', 'abandoned', 'completed', 'failed', 'other']);
const labels: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
 'Enquiries by source': SOURCE,
 'Call outcomes': CALL,
});
const MAX_COUNT = 1_000_000_000;
const integer = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n <= MAX_COUNT && n >= 0;
const record = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
export function summarizeMonthlyInsight(payload: Record<string, unknown>): string | null {
 if (Object.keys(payload).some(k => !['month','base','rows'].includes(k))) return null;
 const {month, base, rows} = payload;
 if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
  !integer(base) || base < 10 || !Array.isArray(rows) || rows.length < 1 || rows.length > 13) return null;
 const seen = new Set<string>();
 const denominators = new Map<string, number>();
 const counts = new Map<string, number>();
 const lines: string[] = [];
 for (const row of rows) {
  if (!record(row) || Object.keys(row).length !== 4 || Object.keys(row).some(k => !['section','label','count','base'].includes(k))) return null;
  const {section,label,count,base:den} = row;
  if (typeof section !== 'string' || !Object.prototype.hasOwnProperty.call(labels,section) ||
   typeof label !== 'string' || !labels[section].has(label) ||
   !integer(count) || !integer(den) || count < 5 || den < 10 || count > den ||
   (section === 'Enquiries by source' && den !== base)) return null;
  const key = section + ':' + label;
  if (seen.has(key) || (denominators.has(section) && denominators.get(section) !== den)) return null;
  seen.add(key); denominators.set(section,den);
  const total = (counts.get(section) ?? 0) + count;
  if (total > den) return null;
  counts.set(section,total);
  lines.push(section + ' — ' + label + ': ' + count + ' of ' + den + '.');
 }
 // Deterministic order and whole-row boundary; no partial numbers at length limit.
 const summary = lines.sort().reduce((out,line) => out.length + line.length + 1 <= 600 ? (out ? out + ' ' : '') + line : out,'');
 return summary || null;
}
