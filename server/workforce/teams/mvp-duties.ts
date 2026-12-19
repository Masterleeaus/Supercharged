/**
 * MVP Agent Team duties (#489): Sales quote follow-up, Operations stale-booking sweep, and Finance
 * Administration overdue reminders and weekly reconciliation.
 *
 * Deterministic first. Each duty takes rows the caller read from the canonical Supercharged tables
 * (estimates, booking requests, invoices, invoice payments) and returns draft outputs. Nothing here
 * sends a message, creates a task, or moves money. Every customer-facing message and every money-related
 * review is marked requiresApproval. Rows for another company are refused, not drafted.
 *
 * Optional wording: a customer message may get its text from the #710 model interface (ModelProvider.complete).
 * The template text is always produced first. If no provider is configured, or the call fails, the template
 * stays and the run reports modelStatus 'not_configured' or 'unavailable'. The core workflow never fails.
 *
 * Type-only imports, so this file runs with node --experimental-transform-types and no installed packages.
 */
import type { ModelProvider, ModelRequest } from '../runtime/model-provider.ts';

export type MvpTeam = 'sales' | 'operations' | 'finance-admin';

/** Row shapes the caller maps from canonical records. Amounts are integer minor units. */
export interface EstimateRow {
  id: string;
  companyId: string;
  customerName: string;
  status: 'open' | 'sent' | 'accepted' | 'declined' | 'expired';
  sentAt: string | null;
  totalCents: number;
}
export interface BookingRow {
  id: string;
  companyId: string;
  customerName: string;
  status: 'requested' | 'confirmed' | 'cancelled';
  requestedAt: string | null;
}
export interface InvoiceRow {
  id: string;
  companyId: string;
  customerName: string;
  dueDate: string | null;
  totalCents: number;
}
export interface PaymentRow {
  id: string;
  companyId: string;
  invoiceId: string;
  amountCents: number;
}

export interface DutyDraft {
  team: MvpTeam;
  dutyId: string;
  companyId: string;
  recordKind: 'estimate' | 'booking_request' | 'invoice';
  recordId: string;
  kind: 'customer_message' | 'staff_task';
  summary: string;
  body: string | null;
  status: 'draft';
  requiresApproval: boolean;
  wording: 'template' | 'model';
}

export interface SkippedRow {
  recordId: string;
  reason: 'other_company' | 'invalid_date' | 'invalid_amount';
}

export interface DutyResult {
  team: MvpTeam;
  dutyId: string;
  drafts: DutyDraft[];
  skipped: SkippedRow[];
}

export type WordingStatus = 'not_requested' | 'not_configured' | 'used' | 'unavailable';

export interface DraftWordingContext {
  runId: string;
  /** The trusted runtime supplies a fresh UUID per logical model turn, persisted before dispatch. */
  nextCallId: () => string;
}

export interface DutyWithWording extends DutyResult {
  wordingStatus: WordingStatus;
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MAX_MODEL_OUTPUT_TOKENS = 300;
const MAX_MODEL_TEXT_CHARS = 2000;

function isCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** Whole hours (or days) since an ISO timestamp; null when absent or unparseable. */
function elapsed(iso: string | null, now: number, unitMs: number): number | null {
  if (iso === null) return null;
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return null;
  return (now - at) / unitMs;
}

function money(cents: number): string {
  return (cents / 100).toFixed(2);
}

function draft(
  base: Omit<DutyDraft, 'status' | 'wording'>,
): DutyDraft {
  return { ...base, status: 'draft', wording: 'template' };
}

/** Sales: an estimate that was sent and has no answer after the quiet period. */
export function quietQuoteFollowUp(input: {
  companyId: string;
  estimates: readonly EstimateRow[];
  now: Date;
  quietDays?: number;
}): DutyResult {
  const dutyId = 'quiet-quote-follow-up';
  const quietDays = input.quietDays ?? 3;
  const drafts: DutyDraft[] = [];
  const skipped: SkippedRow[] = [];
  for (const row of input.estimates) {
    if (row.companyId !== input.companyId) {
      skipped.push({ recordId: row.id, reason: 'other_company' });
      continue;
    }
    if (row.status !== 'sent') continue;
    if (!isCents(row.totalCents)) {
      skipped.push({ recordId: row.id, reason: 'invalid_amount' });
      continue;
    }
    const days = elapsed(row.sentAt, input.now.getTime(), DAY_MS);
    if (days === null) {
      skipped.push({ recordId: row.id, reason: 'invalid_date' });
      continue;
    }
    if (days < quietDays) continue;
    const amount = money(row.totalCents);
    drafts.push(draft({
      team: 'sales',
      dutyId,
      companyId: input.companyId,
      recordKind: 'estimate',
      recordId: row.id,
      kind: 'customer_message',
      summary: `Quote of ${amount} for ${row.customerName} was sent ${Math.floor(days)} days ago with no recorded answer.`,
      body: `Hello ${row.customerName}, we are following up on our quote of ${amount}. Happy to answer questions or adjust the scope. [Draft: review before sending]`,
      requiresApproval: true,
    }));
  }
  return { team: 'sales', dutyId, drafts, skipped };
}

/** Operations: a booking request that is still unconfirmed after the staleness window. Internal task only. */
export function staleBookingSweep(input: {
  companyId: string;
  bookings: readonly BookingRow[];
  now: Date;
  staleHours?: number;
}): DutyResult {
  const dutyId = 'stale-booking-sweep';
  const staleHours = input.staleHours ?? 24;
  const drafts: DutyDraft[] = [];
  const skipped: SkippedRow[] = [];
  for (const row of input.bookings) {
    if (row.companyId !== input.companyId) {
      skipped.push({ recordId: row.id, reason: 'other_company' });
      continue;
    }
    if (row.status !== 'requested') continue;
    const hours = elapsed(row.requestedAt, input.now.getTime(), HOUR_MS);
    if (hours === null) {
      skipped.push({ recordId: row.id, reason: 'invalid_date' });
      continue;
    }
    if (hours < staleHours) continue;
    drafts.push(draft({
      team: 'operations',
      dutyId,
      companyId: input.companyId,
      recordKind: 'booking_request',
      recordId: row.id,
      kind: 'staff_task',
      summary: `Booking request from ${row.customerName} has had no confirmation for ${Math.floor(hours)} hours. Assign someone to confirm or decline.`,
      body: null,
      requiresApproval: false,
    }));
  }
  return { team: 'operations', dutyId, drafts, skipped };
}

function paidByInvoice(
  companyId: string,
  payments: readonly PaymentRow[],
  skipped: SkippedRow[],
): Map<string, number> {
  const paid = new Map<string, number>();
  for (const payment of payments) {
    if (payment.companyId !== companyId) {
      skipped.push({ recordId: payment.id, reason: 'other_company' });
      continue;
    }
    if (!isCents(payment.amountCents)) {
      skipped.push({ recordId: payment.id, reason: 'invalid_amount' });
      continue;
    }
    paid.set(payment.invoiceId, (paid.get(payment.invoiceId) ?? 0) + payment.amountCents);
  }
  return paid;
}

/** Finance Administration: an invoice with an unpaid balance past its due date. Reminder is a draft for approval. */
export function overdueReminders(input: {
  companyId: string;
  invoices: readonly InvoiceRow[];
  payments: readonly PaymentRow[];
  now: Date;
}): DutyResult {
  const dutyId = 'overdue-reminders';
  const drafts: DutyDraft[] = [];
  const skipped: SkippedRow[] = [];
  const paid = paidByInvoice(input.companyId, input.payments, skipped);
  for (const row of input.invoices) {
    if (row.companyId !== input.companyId) {
      skipped.push({ recordId: row.id, reason: 'other_company' });
      continue;
    }
    if (!isCents(row.totalCents)) {
      skipped.push({ recordId: row.id, reason: 'invalid_amount' });
      continue;
    }
    if (row.dueDate === null) continue;
    const daysPastDue = elapsed(row.dueDate, input.now.getTime(), DAY_MS);
    if (daysPastDue === null) {
      skipped.push({ recordId: row.id, reason: 'invalid_date' });
      continue;
    }
    const balance = row.totalCents - (paid.get(row.id) ?? 0);
    if (balance <= 0 || daysPastDue < 0) continue;
    const amount = money(balance);
    drafts.push(draft({
      team: 'finance-admin',
      dutyId,
      companyId: input.companyId,
      recordKind: 'invoice',
      recordId: row.id,
      kind: 'customer_message',
      summary: `Invoice for ${row.customerName} has ${amount} unpaid, ${Math.floor(daysPastDue)} days past due.`,
      body: `Hello ${row.customerName}, a friendly reminder that ${amount} is outstanding on your invoice. Please get in touch if you have already paid or have a question. [Draft: review before sending]`,
      requiresApproval: true,
    }));
  }
  return { team: 'finance-admin', dutyId, drafts, skipped };
}

/** Finance Administration: invoices paid above their total. No money is moved; a person reviews and approves. */
export function weeklyReconciliation(input: {
  companyId: string;
  invoices: readonly InvoiceRow[];
  payments: readonly PaymentRow[];
}): DutyResult {
  const dutyId = 'weekly-reconciliation';
  const drafts: DutyDraft[] = [];
  const skipped: SkippedRow[] = [];
  const paid = paidByInvoice(input.companyId, input.payments, skipped);
  for (const row of input.invoices) {
    if (row.companyId !== input.companyId) {
      skipped.push({ recordId: row.id, reason: 'other_company' });
      continue;
    }
    if (!isCents(row.totalCents)) {
      skipped.push({ recordId: row.id, reason: 'invalid_amount' });
      continue;
    }
    const over = (paid.get(row.id) ?? 0) - row.totalCents;
    if (over <= 0) continue;
    drafts.push(draft({
      team: 'finance-admin',
      dutyId,
      companyId: input.companyId,
      recordKind: 'invoice',
      recordId: row.id,
      kind: 'staff_task',
      summary: `Invoice for ${row.customerName} has payments ${money(over)} above its total. Review the payments; any refund needs approval.`,
      body: null,
      requiresApproval: true,
    }));
  }
  return { team: 'finance-admin', dutyId, drafts, skipped };
}

/**
 * Adds model wording to customer-message drafts only. Staff tasks never leave the process.
 * Never throws: refusals, errors, empty or oversize text keep the template and mark 'unavailable'.
 */
export async function addModelWording(
  result: DutyResult,
  provider: Pick<ModelProvider, 'complete'> | null,
  context: DraftWordingContext,
): Promise<DutyWithWording> {
  const messages = result.drafts.filter((d) => d.kind === 'customer_message');
  if (messages.length === 0) return { ...result, wordingStatus: 'not_requested' };
  if (!provider || typeof provider.complete !== 'function') {
    return { ...result, wordingStatus: 'not_configured' };
  }
  const drafts: DutyDraft[] = [];
  let failed = false;
  for (const item of result.drafts) {
    if (item.kind !== 'customer_message') {
      drafts.push(item);
      continue;
    }
    const request: ModelRequest = {
      companyId: item.companyId,
      runId: context.runId,
      callId: context.nextCallId(),
      system: 'Write one short, polite customer message. Plain text only. Do not promise discounts, refunds or dates. Keep the placeholder "[Draft: review before sending]" at the end.',
      prompt: item.summary,
      maxOutputTokens: MAX_MODEL_OUTPUT_TOKENS,
    };
    let text: string | null = null;
    try {
      const outcome = await provider.complete(request);
      if (outcome.ok && outcome.text.trim().length > 0 && outcome.text.length <= MAX_MODEL_TEXT_CHARS) {
        text = outcome.text.trim();
      }
    } catch {
      text = null;
    }
    if (text === null) {
      failed = true;
      drafts.push(item);
    } else {
      drafts.push({ ...item, body: text, wording: 'model' });
    }
  }
  return { ...result, drafts, wordingStatus: failed ? 'unavailable' : 'used' };
}
