// #883 isolated reference. Only detached, server-derived projections are supported.
// Neither authenticates an actor/issuer nor issues a credential or assigns a worker.
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const time = v => Number.isSafeInteger(v) && v >= 0 && v <= 8640000000000000;
const version = v => Number.isSafeInteger(v) && v > 0 && v <= 2147483647;
function record(v, keys) {
  return v !== null && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype &&
    Reflect.ownKeys(v).length === keys.length && keys.every(k => {
      const d = Object.getOwnPropertyDescriptor(v, k);
      return d?.enumerable && Object.hasOwn(d, 'value');
    });
}
function dense(v, max) {
  if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype || v.length > max || Reflect.ownKeys(v).length !== v.length + 1) return null;
  const copy = [];
  for (let i = 0; i < v.length; i++) {
    const d = Object.getOwnPropertyDescriptor(v, String(i));
    if (!d?.enumerable || !Object.hasOwn(d, 'value')) return null;
    copy.push(d.value);
  }
  return copy;
}
const contextKeys = ['company','worker','capability','requirementVersion','asOf','actor','access','source','issuers'];
const rowKeys = ['company','worker','capability','requirementVersion','id','source','issuer','assessmentRef','issuedAt','expiresAt','revokedAt','assessment','review'];
const result = (state, reason, renewalReview = false) => ({state, reason, renewalReview, requiresCanonicalRecheck:true});
export function projectCompetency(context, evidence) {
  if (!record(context, contextKeys) || ![context.company,context.worker,context.capability,context.actor].every(id) || !version(context.requirementVersion) || !time(context.asOf)) return result('unknown','invalid-context');
  // Access, source and issuers are inputs supplied by the trusted adapter, never inferred here.
  if (context.access !== 'allowed') return result('unknown','access-not-established');
  const issuers = dense(context.issuers, 100);
  if (!id(context.source) || !issuers || !issuers.every(id) || !issuers.length || new Set(issuers).size !== issuers.length) return result('unknown','source-not-established');
  const rows = dense(evidence, 200);
  if (!rows) return result('unknown','invalid-evidence-list');
  const seen = new Map();
  for (const r of rows) {
    if (!record(r,rowKeys) || ![r.id,r.source,r.issuer,r.assessmentRef].every(id) || !version(r.requirementVersion)) return result('unknown','invalid-evidence');
    if (r.company !== context.company || r.worker !== context.worker || r.capability !== context.capability) return result('unknown','scope-mismatch');
    if (r.requirementVersion !== context.requirementVersion) return result('unknown','stale-requirement');
    if (r.source !== context.source || !issuers.includes(r.issuer)) return result('unknown','untrusted-source');
    if (!time(r.issuedAt) || !time(r.expiresAt) || r.issuedAt > context.asOf || r.expiresAt <= r.issuedAt ||
        (r.revokedAt !== null && (!time(r.revokedAt) || r.revokedAt < r.issuedAt || r.revokedAt > context.asOf))) return result('unknown','invalid-time');
    if (!['pass','fail','pending'].includes(r.assessment) || !['accepted','pending','rejected'].includes(r.review)) return result('unknown','invalid-assessment');
    const fingerprint = JSON.stringify(rowKeys.map(k => r[k]));
    if (seen.has(r.id) && seen.get(r.id).fingerprint !== fingerprint) return result('unknown','conflicting-evidence');
    seen.set(r.id,{row:r,fingerprint});
  }
  const unique = [...seen.values()].map(v => v.row);
  if (!unique.length) return result('unknown','no-evidence');
  // Conservative policy for this requirement: an applicable revocation requires review
  // even if another record looks current; canonical owner decides reinstatement.
  if (unique.some(r => r.revokedAt !== null)) return result('revoked','revocation-recorded',true);
  const accepted = unique.filter(r => r.assessment === 'pass' && r.review === 'accepted');
  if (accepted.some(r => r.expiresAt > context.asOf)) return result('verified','current-accepted-assessment');
  if (accepted.length) return result('expired','accepted-evidence-expired',true);
  return result('evidenced','assessment-not-accepted');
}
