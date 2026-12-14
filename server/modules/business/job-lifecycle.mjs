// Original target implementation guided by Sorted #644 and the canonical
// Supercharged work_orders, visits and job_signoffs schema. These pure rules
// require authorized, complete database snapshots inside a locked transaction.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id = value => typeof value === 'string' && UUID.test(value);
const jobs = new Set(['draft', 'scheduled', 'in_progress', 'completed', 'cancelled']);
const visits = new Set(['scheduled', 'arrived', 'in_progress', 'completed', 'cancelled']);
const terminal = new Set(['completed', 'cancelled']);
const jobEdges = { draft: ['scheduled', 'cancelled'], scheduled: ['in_progress', 'cancelled'], in_progress: ['completed', 'cancelled'], completed: [], cancelled: [] };
const visitEdges = { scheduled: ['arrived', 'cancelled'], arrived: ['in_progress', 'cancelled'], in_progress: ['completed', 'cancelled'], completed: [], cancelled: [] };
function jobRecord(companyId, job) {
  if (!id(companyId) || !job || job.companyId !== companyId || !id(job.id)) throw Error('Job unavailable');
  if (!jobs.has(job.status)) throw Error('Invalid job status');
}
function visitRecord(job, visit) {
  if (!visit || visit.companyId !== job.companyId || visit.workOrderId !== job.id || !id(visit.id)) throw Error('Visit unavailable');
  if (!visits.has(visit.status)) throw Error('Invalid visit status');
}
function timestamp(now) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw Error('Invalid timestamp');
  return new Date(now.getTime());
}
function visitSnapshot(job, rows) {
  if (!Array.isArray(rows)) throw Error('Visit snapshot required');
  const seen = new Set();
  for (const row of rows) {
    visitRecord(job, row);
    if (seen.has(row.id)) throw Error('Duplicate visit');
    seen.add(row.id);
  }
}
function hasNote(value) { return typeof value === 'string' && value.trim().length > 0; }

// The caller resolves current company membership from the database, not from
// a submitted role or user id alone. Never changes visit ownership or status.
export function planVisitAssignment(companyId, job, visit, membership) {
  jobRecord(companyId, job);
  visitRecord(job, visit);
  if (terminal.has(job.status) || visit.status !== 'scheduled') throw Error('Visit cannot be assigned');
  if (!membership || membership.companyId !== companyId || !id(membership.userId) || membership.active !== true) throw Error('Active company membership required');
  return visit.assignedUserId === membership.userId ? null : Object.freeze({ assignedUserId: membership.userId });
}

export function planVisitTransition(companyId, job, visit, next, now) {
  jobRecord(companyId, job);
  visitRecord(job, visit);
  const at = timestamp(now);
  if (!visits.has(next)) throw Error('Invalid visit status');
  if (next === visit.status) return null;
  if (terminal.has(job.status) || !visitEdges[visit.status].includes(next)) throw Error('Invalid visit transition');
  if (next !== 'cancelled' && job.status === 'draft') throw Error('Schedule job before recording visit activity');
  if (next === 'completed' && job.status !== 'in_progress') throw Error('Start job before completing visit');
  if (next !== 'cancelled' && !id(visit.assignedUserId)) throw Error('Staff assignment required');
  if (next === 'arrived') return Object.freeze({ status: next, arrivedAt: at });
  if (next === 'completed') return Object.freeze({ status: next, completedAt: at });
  return Object.freeze({ status: next });
}

// Evidence and criteria are complete, server-loaded snapshots, never request
// flags. A note or a recorded signoff suffices for the minimal MVP closeout.
export function assertJobCompletion(companyId, job, rows, signoffs, criteria) {
  jobRecord(companyId, job);
  visitSnapshot(job, rows);
  if (!Array.isArray(signoffs) || !Array.isArray(criteria)) throw Error('Completion snapshot required');
  const completed = rows.filter(row => row.status === 'completed');
  if (!completed.length || rows.some(row => !terminal.has(row.status))) throw Error('Finish all visits and complete at least one');
  const visitIds = new Set(rows.map(row => row.id));
  for (const s of signoffs) {
    if (!s || s.companyId !== companyId || !visitIds.has(s.visitId) || !id(s.id) || !hasNote(s.signerName)) throw Error('Invalid signoff snapshot');
  }
  if (completed.some(row => !hasNote(row.techNotes) && !signoffs.some(s => s.visitId === row.id))) throw Error('Completion evidence required');
  for (const c of criteria) {
    if (!c || typeof c.required !== 'boolean' || typeof c.completed !== 'boolean') throw Error('Invalid completion criterion');
    if (c.required && !c.completed) throw Error('Required completion criteria outstanding');
  }
}

export function planJobTransition(companyId, job, next, now, snapshot) {
  jobRecord(companyId, job);
  const at = timestamp(now);
  if (!jobs.has(next)) throw Error('Invalid job status');
  if (next === job.status) return null;
  if (!jobEdges[job.status].includes(next)) throw Error('Invalid job transition');
  const rows = snapshot?.visits;
  visitSnapshot(job, rows);
  // Historical visits could advance before their parent. Allow an explicit
  // normal parent transition using persisted assigned activity as evidence;
  // never rewind a visit or bypass the completion evidence gate.
  const recordedActivity = row => ['arrived', 'in_progress', 'completed'].includes(row.status) && id(row.assignedUserId);
  if (next === 'scheduled' && !rows.some(row => row.status === 'scheduled' || recordedActivity(row))) throw Error('Scheduled visit required');
  if (next === 'in_progress' && !rows.some(recordedActivity)) throw Error('Active assigned visit required');
  if (next === 'cancelled' && rows.some(row => !terminal.has(row.status))) throw Error('Cancel outstanding visits first');
  if (next === 'completed') {
    assertJobCompletion(companyId, job, rows, snapshot.signoffs, snapshot.criteria);
    return Object.freeze({ status: next, completedAt: at });
  }
  return Object.freeze({ status: next });
}
