// #871 isolated reference only. Inputs must be a server-derived JSON projection;
// this function neither authenticates claims nor reserves or assigns workers.
const MAX_WORKERS = 200;
const id = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v);
const integer = v => Number.isSafeInteger(v) && v >= 0 && v <= 1_000_000;
function denseArray(v, max) {
  if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype || v.length > max) return false;
  const d = Object.getOwnPropertyDescriptors(v);
  if (Reflect.ownKeys(d).length !== v.length + 1) return false;
  for (let i = 0; i < v.length; i++) if (!d[i]?.enumerable || !Object.hasOwn(d[i], 'value')) return false;
  return true;
}
const ids = v => denseArray(v, 100) && v.every(id) && new Set(v).size === v.length;
const bool = v => typeof v === 'boolean';
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const coord = v => typeof v === 'number' && Number.isFinite(v);
const location = v => v === undefined || v === null || (record(v, ['lat', 'lon']) && coord(v.lat) && Math.abs(v.lat) <= 90 && coord(v.lon) && Math.abs(v.lon) <= 180);
function record(v, keys, optional = []) {
  if (!v || Object.getPrototypeOf(v) !== Object.prototype) return false;
  const descriptors = Object.getOwnPropertyDescriptors(v);
  return Reflect.ownKeys(descriptors).every(k => typeof k === 'string' && (keys.includes(k) || optional.includes(k)) && descriptors[k].enumerable && Object.hasOwn(descriptors[k], 'value')) && keys.every(k => Object.hasOwn(descriptors, k));
}
const result = (reason, eligible = [], excluded = []) => ({kind: eligible.length ? 'recommendation' : 'abstain', reason, eligible, excluded, requiresCanonicalRecheck: true});
export function recommendDispatch(context, projection) {
  if (!record(context, ['companyId', 'jobId', 'revision']) || !id(context.companyId) || !id(context.jobId) || !integer(context.revision)) return result('invalid_context');
  if (!record(projection, ['companyId', 'jobId', 'revision', 'requiredSkills', 'humanRequired', 'siteId', 'demand', 'dispatchable', 'workers']) || !id(projection.companyId) || !id(projection.jobId) || !integer(projection.revision)) return result('invalid_projection');
  if (projection.companyId !== context.companyId || projection.jobId !== context.jobId) return result('scope_mismatch');
  if (projection.revision !== context.revision) return result('stale_revision');
  if (!ids(projection.requiredSkills) || !bool(projection.humanRequired) || !id(projection.siteId) || !integer(projection.demand) || projection.demand === 0 || !bool(projection.dispatchable)) return result('invalid_job_evidence');
  if (!projection.dispatchable) return result('not_dispatchable');
  if (!denseArray(projection.workers, MAX_WORKERS)) return result('invalid_worker_list');
  const eligible = [], excluded = [], seen = new Set();
  for (const w of projection.workers) {
    if (!record(w, ['companyId', 'workerId', 'jobId', 'jobRevision', 'available', 'conflict', 'capacity', 'allocated', 'skills', 'human', 'allowedSites'], ['location']) || !id(w.companyId) || !id(w.workerId) || !id(w.jobId) || !integer(w.jobRevision)) return result('invalid_worker_evidence');
    if (w.companyId !== context.companyId || w.jobId !== context.jobId) return result('scope_mismatch');
    if (w.jobRevision !== context.revision) return result('stale_worker_evidence');
    if (seen.has(w.workerId)) return result('duplicate_worker');
    seen.add(w.workerId);
    let reason = null;
    if (!bool(w.available) || !bool(w.conflict) || !integer(w.capacity) || !integer(w.allocated) || !ids(w.skills) || !bool(w.human) || !ids(w.allowedSites) || !location(w.location)) reason = 'invalid_worker_evidence';
    else if (!w.available || w.conflict) reason = 'unavailable_or_conflict';
    else if (w.allocated > w.capacity || w.capacity - w.allocated < projection.demand) reason = 'insufficient_capacity';
    else if (!projection.requiredSkills.every(skill => w.skills.includes(skill))) reason = 'missing_competency';
    else if (projection.humanRequired && !w.human) reason = 'human_required';
    else if (!w.allowedSites.includes(projection.siteId)) reason = 'site_not_permitted';
    if (reason) excluded.push({workerId: w.workerId, reason});
    else eligible.push({workerId: w.workerId, remainingCapacity: w.capacity - w.allocated - projection.demand, reason: 'verified_constraints_satisfied'});
  }
  // Capacity headroom then stable opaque ID; geography is deliberately not ETA or a ranking signal.
  eligible.sort((a, b) => b.remainingCapacity - a.remainingCapacity || compare(a.workerId, b.workerId));
  excluded.sort((a, b) => compare(a.workerId, b.workerId));
  return result(eligible.length ? 'eligible_workers' : 'no_eligible_worker', eligible, excluded);
}
