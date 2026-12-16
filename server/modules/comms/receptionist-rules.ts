/**
 * Receptionist consent, opt-out and human handoff rules (issue #556, child of #325).
 *
 * - An opt-out heard on a call or read in an SMS suppresses the caller's number on every phone-keyed channel
 *   (sms, whatsapp and phone), so no automated callback, text or WhatsApp message can follow on any of them.
 *   The pre-send gate already refuses a suppressed address, so this module only has to write the suppression.
 * - An escalation (the caller asks for a person, reports something urgent, or complains) opens a handoff
 *   record for the thread. While a handoff is open, automated replies on that thread are refused.
 * - Nothing here sends a message or books anything. It writes suppression and handoff records and answers
 *   whether automation may act.
 */
import type { SuppressionList } from './suppression.ts';
import { matchExactIntent } from '../../intelligence/exact-intent-match.ts';

/** Channels keyed by the same phone number. An opt-out on any of them covers all of them. */
export const PHONE_KEYED_CHANNELS = ['sms', 'whatsapp', 'phone'] as const;

export type EscalationReason = 'person_requested' | 'urgent' | 'complaint';
export const ESCALATION_REASONS: readonly EscalationReason[] = ['person_requested', 'urgent', 'complaint'];

export interface HandoffRecord {
  id: string;
  companyId: string;
  threadId: string;
  reason: EscalationReason;
  openedAt: string;
  closedAt: string | null;
}

/** Storage port for handoff records. Every call is scoped to one company. */
export interface HandoffStore {
  /** Opens a handoff, or returns the one already open for this thread. */
  open(companyId: string, threadId: string, reason: EscalationReason, at: Date): Promise<HandoffRecord>;
  /** The open handoff for this thread, or null. */
  findOpen(companyId: string, threadId: string): Promise<HandoffRecord | null>;
  /** Closes the open handoff when a person hands the thread back. Returns false when none was open. */
  close(companyId: string, threadId: string, at: Date): Promise<boolean>;
}

export type OptOutResult = { ok: true; channels: readonly string[] } | { ok: false; reason: 'invalid_input' | 'write_failed' };

/**
 * Suppresses the number on every phone-keyed channel. Every write is attempted; the result is ok only when
 * all of them succeeded, so the caller retries the delivery rather than treating a partial write as done.
 */
export function recordPhoneOptOut(
  suppression: SuppressionList,
  companyId: string,
  phone: string,
  actorId = 'system',
): OptOutResult {
  if (typeof companyId !== 'string' || typeof phone !== 'string' || phone.trim() === '') {
    return { ok: false, reason: 'invalid_input' };
  }
  let failed = false;
  for (const channel of PHONE_KEYED_CHANNELS) {
    try {
      const result = suppression.suppress(companyId, { channel, address: phone, reason: 'unsubscribed', actorId });
      if (result.ok === false) failed = true;
    } catch {
      failed = true;
    }
  }
  return failed ? { ok: false, reason: 'write_failed' } : { ok: true, channels: PHONE_KEYED_CHANNELS };
}

const PERSON_RE = /\b(speak|talk|put me through)\b.{0,30}\b(person|human|someone|somebody|staff|manager|owner|real)\b|\b(human|real person|operator|manager)\s*(please)?\s*[.!?]*$/i;
const URGENT_RE = /\b(urgent|emergency|flood(ing)?|burst|gas leak|fire|sparking|no power|asap|right now)\b/i;
const COMPLAINT_RE = /\b(complain(t)?|unhappy|not happy|disappointed|refund|terrible|awful|rude|damaged?)\b/i;

/**
 * Classifies a caller's words. Conservative on purpose: when it is unsure it returns null and the normal flow
 * continues, and the person can still ask again. Urgent wins over a complaint, which wins over a plain request.
 */
export function classifyEscalation(text: unknown): EscalationReason | null {
  if (typeof text !== 'string' || text.trim() === '') return null;
  const value = text.slice(0, 2000);
  if (URGENT_RE.test(value)) return 'urgent';
  if (COMPLAINT_RE.test(value)) return 'complaint';
  if (PERSON_RE.test(value)) return 'person_requested';
  return null;
}

/** Exact explicit customer intent, not a booking/send or incident-fact authority.
 * Recovered #870 phrases share the existing deterministic intelligence matcher.
 * Unknown prose, negation and mixed requests are left for clarification. */
export type CustomerEnquiryIntent = 'book' | 'quote' | 'callback' | 'complaint';
const explicitAliases = (phrases: readonly string[]): string[] =>
  phrases.flatMap(phrase => ['', '.', '!', '?'].map(suffix => phrase + suffix));
const ENQUIRY_DEFINITIONS = [
  { name: 'customer.book', aliases: explicitAliases(['please book', 'i would like to book']) },
  { name: 'customer.quote', aliases: explicitAliases(['please send a quote', 'i would like a quote']) },
  { name: 'customer.callback', aliases: explicitAliases(['please call me back']) },
  { name: 'customer.complaint', aliases: explicitAliases(['i want to make a complaint', 'i have a complaint', 'please help with a complaint']) },
] as const;

export function classifyCustomerEnquiry(text: unknown): CustomerEnquiryIntent | null {
  const result = matchExactIntent(text, ENQUIRY_DEFINITIONS);
  if (result.kind !== 'matched') return null;
  switch (result.name) {
    case 'customer.book': return 'book';
    case 'customer.quote': return 'quote';
    case 'customer.callback': return 'callback';
    case 'customer.complaint': return 'complaint';
    default: return null;
  }
}

/** Only explicit, non-conflicting enquiries can skip the model in the staff routing task.
 * The preview is the request; an unrelated or contradictory subject never authorizes it. */
export function classifyEnquiryForRouting(subject: unknown, preview: unknown): 'booking' | 'quote' | 'callback' | 'complaint' | null {
  const intent = classifyCustomerEnquiry(preview);
  if (!intent) return null;
  if (subject !== undefined && subject !== null && subject !== '') {
    if (typeof subject !== 'string') return null;
    const subjectIntent = classifyCustomerEnquiry(subject);
    const generic = ['new enquiry', 'enquiry', 'message', 'new message'].includes(subject.trim().toLowerCase());
    if (!generic && subjectIntent !== intent) return null;
  }
  return intent === 'book' ? 'booking' : intent;
}

export type AutomationDecision = { allowed: true } | { allowed: false; reason: 'handed_off' | 'check_failed' };

/** Whether an automated reply may go out on this thread. Fails closed when the store cannot be read. */
export async function automatedReplyAllowed(
  store: HandoffStore,
  companyId: string,
  threadId: string,
): Promise<AutomationDecision> {
  try {
    const open = await store.findOpen(companyId, threadId);
    return open ? { allowed: false, reason: 'handed_off' } : { allowed: true };
  } catch {
    return { allowed: false, reason: 'check_failed' };
  }
}

/** In-memory store for tests and fixtures. Production uses a company-scoped table behind withTenant(). */
export function createInMemoryHandoffStore(): HandoffStore & { all(): HandoffRecord[] } {
  const rows: HandoffRecord[] = [];
  let seq = 0;
  const findOpenRow = (companyId: string, threadId: string) =>
    rows.find((r) => r.companyId === companyId && r.threadId === threadId && r.closedAt === null) ?? null;
  return {
    async open(companyId, threadId, reason, at) {
      if (!ESCALATION_REASONS.includes(reason)) throw new TypeError('handoff: unknown reason');
      const existing = findOpenRow(companyId, threadId);
      if (existing) return { ...existing };
      seq += 1;
      const row: HandoffRecord = { id: `handoff-${seq}`, companyId, threadId, reason, openedAt: at.toISOString(), closedAt: null };
      rows.push(row);
      return { ...row };
    },
    async findOpen(companyId, threadId) {
      const row = findOpenRow(companyId, threadId);
      return row ? { ...row } : null;
    },
    async close(companyId, threadId, at) {
      const row = findOpenRow(companyId, threadId);
      if (!row) return false;
      row.closedAt = at.toISOString();
      return true;
    },
    all: () => rows.map((r) => ({ ...r })),
  };
}
