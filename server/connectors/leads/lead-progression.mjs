// Native intake lead triage: a verified human records a decision, not consent,
// a campaign response, a booking, or permission to send a message.
import { createHash } from 'node:crypto';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId = v => typeof v === 'string' && UUID.test(v);
const states = new Set(['discovered','qualified','decline','escalation']);
const targets = new Set(['qualified','decline','escalation']);
const validRevision = v => Number.isInteger(v) && v >= 0 && v < 2147483647;
export class LeadProgressionError extends Error {
  constructor(code) { super(code); this.code = code; }
}
const fail = code => { throw new LeadProgressionError(code); };
export function parseLeadProgression(value) {
  const names = ['operationId','expectedRevision','target','reason'];
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype || Reflect.ownKeys(value).length !== names.length) fail('invalid_transition');
  const result = {};
  for (const k of names) {
    const d = Object.getOwnPropertyDescriptor(value,k);
    if (!d?.enumerable || !Object.hasOwn(d,'value')) fail('invalid_transition');
    result[k] = d.value;
  }
  if (!validId(result.operationId) || !validRevision(result.expectedRevision) || !targets.has(result.target) || typeof result.reason !== 'string' || !result.reason.trim() || result.reason.length > 1000) fail('invalid_transition');
  return { ...result, operationId: result.operationId.toLowerCase(), reason: result.reason.trim() };
}
/** Existing canonical membership authority, for both list and mutation. */
export async function requireLeadManager(db, companyId, actorId) {
  if (!validId(companyId) || typeof actorId !== 'string' || !actorId.trim() || actorId.length > 255) fail('forbidden');
  const auth = (await db.query(`SELECT current_setting('app.company_id',true) AS tenant, public.business_actor_role($1,$2) AS role`, [companyId,actorId])).rows;
  if (auth.length !== 1 || auth[0].tenant !== companyId || !['owner','admin'].includes(auth[0].role)) fail('forbidden');
}
const digest = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
/** Must run on the existing withTenant pinned transaction; verifies native membership again.
 * The lead and receipt commit atomically. Same operation ID + input replays; changed input conflicts. */
export async function transitionIntakeLead(db, companyId, actorId, leadId, input) {
  if (!validId(companyId) || !validId(leadId) || typeof actorId !== 'string' || !actorId.trim() || actorId.length > 255) fail('invalid_transition');
  companyId = companyId.toLowerCase(); leadId = leadId.toLowerCase();
  const event = parseLeadProgression(input);
  await requireLeadManager(db, companyId, actorId);
  const hash = digest([companyId,leadId,actorId,event.expectedRevision,event.target,event.reason]);
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[companyId+':intake-lead:'+event.operationId]);
  const current = (await db.query(`SELECT lifecycle_state AS state,lifecycle_revision AS revision FROM public.intake_leads WHERE company_id=$1 AND id=$2 FOR UPDATE`,[companyId,leadId])).rows;
  if (current.length !== 1) fail('not_found');
  const previous = (await db.query(`SELECT lead_id AS "leadId",input_digest AS digest,from_state AS "fromState",target_state AS state,result_revision AS revision FROM public.intake_lead_transition_receipts WHERE company_id=$1 AND operation_id=$2`,[companyId,event.operationId])).rows;
  if (previous.length) {
    const p = previous[0];
    if (previous.length !== 1 || p.leadId !== leadId || p.digest !== hash || !states.has(p.fromState) || p.state !== event.target || p.revision !== event.expectedRevision+1) fail('operation_conflict');
    return { companyId,leadId,state:p.state,revision:p.revision,replayed:true };
  }
  const row = current[0];
  if (!states.has(row.state) || !validRevision(row.revision) || row.revision !== event.expectedRevision) fail('stale_revision');
  if (row.state === 'decline' || row.state === 'escalation' || row.state === event.target || (event.target === 'qualified' && row.state !== 'discovered')) fail('unsupported_transition');
  const changed = (await db.query(`UPDATE public.intake_leads SET lifecycle_state=$3,lifecycle_revision=lifecycle_revision+1 WHERE company_id=$1 AND id=$2 AND lifecycle_revision=$4 AND lifecycle_state=$5 RETURNING lifecycle_state AS state,lifecycle_revision AS revision`,[companyId,leadId,event.target,row.revision,row.state])).rows;
  if (changed.length !== 1 || changed[0].state !== event.target || changed[0].revision !== row.revision+1) fail('stale_revision');
  const saved = (await db.query(`INSERT INTO public.intake_lead_transition_receipts (company_id,operation_id,lead_id,actor_user_id,input_digest,from_state,target_state,result_revision,reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING operation_id AS "operationId"`,[companyId,event.operationId,leadId,actorId,hash,row.state,event.target,changed[0].revision,event.reason])).rows;
  if (saved.length !== 1 || saved[0].operationId !== event.operationId) throw Error('Lead receipt not persisted');
  return {companyId,leadId,state:event.target,revision:changed[0].revision,replayed:false};
}
