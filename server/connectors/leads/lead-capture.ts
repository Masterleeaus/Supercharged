/**
 * One way in to the company lead inbox for every lead source inside the app (#358): the website widget, Google
 * Business Profile polls and anything else that is not a bridge. Each enquiry goes through the shared lead intake
 * rules, so it lands as one canonical lead with its source, and the inbox links the same customer across sources.
 *
 * Capturing a lead never fails or slows the work that found it: until the inbox is wired (the connector platform
 * is on), captureLead does nothing and returns null.
 */
import { normalizeLead, type CanonicalLead, type LeadSource } from './lead-intake.ts';
import type { LeadInboxStore, SaveLeadResult } from './intake-lead-store.ts';

let inbox: LeadInboxStore | null = null;

export function setLeadInbox(next: LeadInboxStore | null): void {
  inbox = next;
}

export type CaptureResult =
  | { status: 'saved'; result: SaveLeadResult }
  | { status: 'invalid'; paths: string[] }
  | { status: 'unavailable' }
  | { status: 'failed' };

/** Validates and stores one enquiry. Never throws. */
export async function captureLead(companyId: string, source: LeadSource, raw: unknown, now: Date = new Date()): Promise<CaptureResult> {
  const store = inbox;
  if (!store) return { status: 'unavailable' };
  const checked = normalizeLead(source, raw, now);
  if (checked.ok === false) return { status: 'invalid', paths: checked.errors.map((e) => e.path) };
  return saveLead(store, companyId, checked.lead);
}

async function saveLead(store: LeadInboxStore, companyId: string, lead: CanonicalLead): Promise<CaptureResult> {
  try {
    return { status: 'saved', result: await store.save(companyId, lead) };
  } catch {
    return { status: 'failed' };
  }
}

/** Stores the leads a Google Business Profile poll found. A repeated poll stores nothing new (same sourceRef). */
export async function captureCanonicalLeads(companyId: string, leads: readonly CanonicalLead[]): Promise<{ saved: number; existing: number; failed: number; unavailable: boolean }> {
  const store = inbox;
  const tally = { saved: 0, existing: 0, failed: 0, unavailable: store === null };
  if (!store) return tally;
  for (const lead of leads) {
    const outcome = await saveLead(store, companyId, lead);
    if (outcome.status !== 'saved') tally.failed += 1;
    else if (outcome.result.created) tally.saved += 1;
    else tally.existing += 1;
  }
  return tally;
}
