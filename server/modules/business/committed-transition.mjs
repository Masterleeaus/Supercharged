// #196: canonical committed-transition contract for MVP consumers (#613, #722, #489, #735).
// Pure. Call deriveCommittedTransitions only with the prior row and the resulting row that the
// owning domain transaction locked and wrote, and only after that transaction commits. Audit
// action names are not lifecycle events: a job transition is not necessarily completion and a
// recorded payment is not necessarily full payment, so the typed kind comes from actual state.
// Transitions carry references only (company, record kind and id, statuses, version, paid
// cents). Never put customer details, free text or secrets in a transition or an effect key.
import {createHash} from 'node:crypto';
import {isUnchangedBusinessRow} from './business-mutation-result.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RECORD_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const EFFECT = /^[a-z][a-z0-9_]*(?:[.-][a-z0-9_]+)*$/;
const MAX_CENTS = 2147483647;

// Status vocabularies match job-lifecycle, quote-lifecycle, invoice-lifecycle and booking types.
const RECORDS = Object.freeze({
 job: {statuses: ['draft', 'scheduled', 'in_progress', 'completed', 'cancelled'], created: 'job.created',
  on: {scheduled: 'job.scheduled', in_progress: 'job.started', completed: 'job.completed', cancelled: 'job.cancelled'}},
 visit: {statuses: ['scheduled', 'arrived', 'in_progress', 'completed', 'cancelled'], created: 'visit.created',
  on: {arrived: 'visit.arrived', in_progress: 'visit.started', completed: 'visit.completed', cancelled: 'visit.cancelled'}},
 quote: {statuses: ['draft', 'sent', 'approved', 'declined', 'expired'], created: 'quote.created',
  on: {sent: 'quote.sent', approved: 'quote.approved', declined: 'quote.declined', expired: 'quote.expired'}},
 invoice: {statuses: ['draft', 'sent', 'partial', 'overdue', 'paid', 'void'], created: 'invoice.created',
  on: {overdue: 'invoice.overdue', paid: 'invoice.paid', void: 'invoice.voided'}},
 booking: {statuses: ['confirmed', 'waitlisted', 'cancelled'], created: 'booking.created',
  on: {confirmed: 'booking.confirmed', cancelled: 'booking.cancelled'}},
});
export const COMMITTED_RECORD_KINDS = Object.freeze(Object.keys(RECORDS));
export const COMMITTED_TRANSITION_KINDS = Object.freeze([...new Set(Object.values(RECORDS).flatMap(r =>
 [r.created, ...Object.values(r.on)]).concat(['invoice.issued', 'invoice.payment_recorded', 'booking.rescheduled']))].sort());

const invalid = () => new TypeError('Invalid committed transition');
const company = value => { if (typeof value !== 'string' || !UUID.test(value)) throw invalid(); return value.toLowerCase(); };
const cents = value => Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTS;
const version = value => value == null ? null : (Number.isSafeInteger(value) && value >= 1 ? value : (() => { throw invalid(); })());
function instant(value) {
 if (value == null) return null;
 const time = value instanceof Date ? value.getTime() : (typeof value === 'string' ? Date.parse(value) : NaN);
 if (!Number.isFinite(time)) throw invalid();
 return time;
}

// Reads only the reference fields a consumer needs; everything else on the row is ignored.
function snapshot(kind, companyId, row) {
 const spec = RECORDS[kind];
 if (!row || typeof row !== 'object') throw invalid();
 if (typeof row.companyId !== 'string' || row.companyId.toLowerCase() !== companyId) throw invalid();
 if (typeof row.id !== 'string' || !RECORD_ID.test(row.id) || !spec.statuses.includes(row.status)) throw invalid();
 const out = {id: row.id, status: row.status, version: version(row.version)};
 if (kind === 'invoice') {
  if (!cents(row.paidCents) || !cents(row.totalCents) || row.paidCents > row.totalCents) throw invalid();
  out.paidCents = row.paidCents; out.totalCents = row.totalCents;
 }
 if (kind === 'booking') {
  if (out.version === null) throw invalid(); // bookings move and change status repeatedly; version names the occurrence
  out.startsAt = instant(row.startsAt);
 }
 return out;
}

function transition(companyId, kind, after, type, from, occurrence) {
 return Object.freeze({companyId, recordKind: kind, recordId: after.id, kind: type, from, to: after.status,
  version: after.version, occurrence});
}
// The occurrence names the business event once, independent of the task, run or delivery attempt
// that later acts on it. Forward-only lifecycles reach each status once; versioned records and
// invoice balances add the value that makes a repeat of the same status a new occurrence.
function occurrence(type, after) {
 if (after.version !== null) return type + '@v' + after.version;
 if (type === 'invoice.payment_recorded' || type === 'invoice.overdue') return type + '@paid:' + after.paidCents;
 return type;
}

/**
 * Typed transitions for one committed mutation, oldest first. `before` is null for a creation.
 * An unchanged row (business-mutation-result no-op metadata) or an identical snapshot yields [].
 * Throws on a cross-company pair, a different record, an unknown status or a reversed balance/version.
 */
export function deriveCommittedTransitions({companyId, recordKind, before = null, after}) {
 const co = company(companyId);
 if (!Object.hasOwn(RECORDS, recordKind)) throw invalid();
 const spec = RECORDS[recordKind];
 const next = snapshot(recordKind, co, after);
 if (isUnchangedBusinessRow(after)) return [];
 const make = (type, from) => transition(co, recordKind, next, type, from, occurrence(type, next));
 if (before == null) {
  const out = [make(spec.created, null)];
  if (recordKind === 'invoice' && next.status !== 'draft') throw invalid(); // invoices are created as drafts
  return out;
 }
 const prior = snapshot(recordKind, co, before);
 if (prior.id !== next.id) throw invalid();
 if (prior.version !== null && (next.version === null || next.version < prior.version)) throw invalid();
 const out = [];
 if (recordKind === 'invoice') {
  if (next.totalCents !== prior.totalCents && prior.status !== 'draft') throw invalid();
  if (next.paidCents < prior.paidCents) throw invalid();
  if (prior.status === 'draft' && next.status !== 'draft' && next.status !== 'void') out.push(make('invoice.issued', prior.status));
  if (next.paidCents > prior.paidCents) out.push(make('invoice.payment_recorded', prior.status));
 }
 if (recordKind === 'booking' && next.status !== 'cancelled' && prior.startsAt !== null && next.startsAt !== null &&
     next.startsAt !== prior.startsAt) out.push(make('booking.rescheduled', prior.status));
 if (next.status !== prior.status && Object.hasOwn(spec.on, next.status)) out.push(make(spec.on[next.status], prior.status));
 // A versioned record that changed status or time without a new version is a broken or stale snapshot.
 if (recordKind === 'booking' && next.version === prior.version && (next.status !== prior.status || next.startsAt !== prior.startsAt)) throw invalid();
 return out;
}

/**
 * Stable semantic effect identity: company, canonical record, effect kind and business occurrence.
 * It deliberately ignores task id, task version, run key and delivery attempt, so two tasks, a new
 * template version or a retry after an uncertain write all name the same one-time effect.
 */
export function semanticEffectKey({companyId, recordKind, recordId, effect, occurrence: event}) {
 const co = company(companyId);
 if (!Object.hasOwn(RECORDS, recordKind) || typeof recordId !== 'string' || !RECORD_ID.test(recordId)) throw invalid();
 if (typeof effect !== 'string' || effect.length > 64 || !EFFECT.test(effect)) throw invalid();
 if (typeof event !== 'string' || !event || event.length > 200) throw invalid();
 return createHash('sha256').update(JSON.stringify(['business-effect.v1', co, recordKind, recordId, effect, event])).digest('hex');
}
export function transitionEffectKey(committed, effect) {
 if (!committed || !COMMITTED_TRANSITION_KINDS.includes(committed.kind)) throw invalid();
 return semanticEffectKey({companyId: committed.companyId, recordKind: committed.recordKind,
  recordId: committed.recordId, effect, occurrence: committed.occurrence});
}

/**
 * Fresh-state check a consumer runs on the row it re-read under its own tenant scope, just before acting.
 * 'missing': no row for this company and record. 'superseded': the record has moved on (for example a
 * booking was cancelled or moved, a quote was declined, or an overdue invoice was paid), so the queued
 * action is obsolete. 'current': the transition still describes the record.
 */
export function checkTransitionFresh(committed, current) {
 if (!committed || !COMMITTED_TRANSITION_KINDS.includes(committed.kind) || !Object.hasOwn(RECORDS, committed.recordKind)) throw invalid();
 const co = company(committed.companyId);
 if (current == null || typeof current !== 'object' || current.id !== committed.recordId ||
     typeof current.companyId !== 'string' || current.companyId.toLowerCase() !== co) return 'missing';
 const now = snapshot(committed.recordKind, co, current);
 if (committed.version !== null) {
  if (now.version === null || now.version < committed.version) throw invalid();
  return now.version === committed.version ? 'current' : 'superseded';
 }
 switch (committed.kind) {
  case 'invoice.payment_recorded':
   return now.status !== 'void' && now.paidCents >= paidFrom(committed.occurrence) ? 'current' : 'superseded';
  case 'invoice.overdue':
   return now.status === 'overdue' && now.paidCents === paidFrom(committed.occurrence) ? 'current' : 'superseded';
  case 'invoice.issued':
   return ['sent', 'partial', 'overdue', 'paid'].includes(now.status) ? 'current' : 'superseded';
  default:
   if (committed.kind === RECORDS[committed.recordKind].created) return 'current';
   return now.status === committed.to ? 'current' : 'superseded';
 }
}
function paidFrom(event) {
 const match = /@paid:(\d+)$/.exec(event);
 const paid = match ? Number(match[1]) : NaN;
 if (!cents(paid)) throw invalid();
 return paid;
}
