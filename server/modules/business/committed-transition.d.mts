export type CommittedRecordKind = 'job' | 'visit' | 'quote' | 'invoice' | 'booking';
export type CommittedTransitionKind =
  | 'job.created' | 'job.scheduled' | 'job.started' | 'job.completed' | 'job.cancelled'
  | 'visit.created' | 'visit.arrived' | 'visit.started' | 'visit.completed' | 'visit.cancelled'
  | 'quote.created' | 'quote.sent' | 'quote.approved' | 'quote.declined' | 'quote.expired'
  | 'invoice.created' | 'invoice.issued' | 'invoice.payment_recorded' | 'invoice.overdue' | 'invoice.paid' | 'invoice.voided'
  | 'booking.created' | 'booking.confirmed' | 'booking.rescheduled' | 'booking.cancelled';
export interface CommittedRecordSnapshot {
  id: string;
  companyId: string;
  status: string;
  version?: number | null;
  paidCents?: number;
  totalCents?: number;
  startsAt?: Date | string | null;
  readonly [field: string]: unknown;
}
export interface CommittedTransition {
  readonly companyId: string;
  readonly recordKind: CommittedRecordKind;
  readonly recordId: string;
  readonly kind: CommittedTransitionKind;
  readonly from: string | null;
  readonly to: string;
  readonly version: number | null;
  readonly occurrence: string;
}
export type TransitionFreshness = 'current' | 'superseded' | 'missing';
export const COMMITTED_RECORD_KINDS: readonly CommittedRecordKind[];
export const COMMITTED_TRANSITION_KINDS: readonly CommittedTransitionKind[];
export function deriveCommittedTransitions(input: {
  companyId: string;
  recordKind: CommittedRecordKind;
  before?: CommittedRecordSnapshot | null;
  after: CommittedRecordSnapshot;
}): CommittedTransition[];
export function semanticEffectKey(input: {
  companyId: string;
  recordKind: CommittedRecordKind;
  recordId: string;
  effect: string;
  occurrence: string;
}): string;
export function transitionEffectKey(committed: CommittedTransition, effect: string): string;
export function checkTransitionFresh(committed: CommittedTransition, current: CommittedRecordSnapshot | null | undefined): TransitionFreshness;
