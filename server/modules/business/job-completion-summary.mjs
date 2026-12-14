import { assertJobCompletion } from './job-lifecycle.mjs';

// V12 (#722): pure draft projection, not a sender or a completion authority.
// The mounted caller must supply an authorized, fresh, complete canonical snapshot.
// Do not pass notes, signatures, identifiers or timestamps for individual staff to customers.
export function draftCustomerCompletionSummary(companyId, job, snapshot) {
  if (job?.status !== 'completed') throw Error('Completed job required');
  const at = job.completedAt;
  if (!(at instanceof Date) || !Number.isFinite(at.getTime())) throw Error('Invalid completion time');
  const { visits, signoffs, criteria } = snapshot ?? {};
  assertJobCompletion(companyId, job, visits, signoffs, criteria);
  const completed = visits.filter(visit => visit.status === 'completed');
  for (const visit of completed) {
    if (!(visit.completedAt instanceof Date) || !Number.isFinite(visit.completedAt.getTime()) || visit.completedAt > at) {
      throw Error('Invalid visit completion time');
    }
  }
  const completedAt = at.toISOString();
  const count = completed.length;
  return Object.freeze({
    kind: 'customer_completion_summary',
    status: 'draft',
    subject: 'Service completion summary',
    body: `Your service job was recorded as completed on ${completedAt.slice(0, 10)} (UTC). ${count} ${count === 1 ? 'visit was' : 'visits were'} recorded as completed.`,
    facts: Object.freeze({ completedAt, completedVisits: count }),
  });
}
