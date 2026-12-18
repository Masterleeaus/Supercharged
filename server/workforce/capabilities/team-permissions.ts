/**
 * Agent Team permissions (issue 489). Owner decisions, 16 December 2026:
 * 1. Teams do routine work alone, like reminders, bookings and staff tasks, and ask before anything that
 *    involves money (invoices, payments).
 * 2. The company owner or an admin (the company's managers) can approve a team's request.
 * 3. Each company sets an amount above which only the owner can approve. It defaults to $1,000.
 *
 * This file is the pure rule set: which team actions run alone, which need approval, and which company role may
 * approve a given amount. The live check at decision time is public.team_approval_authority on PostgreSQL
 * (migration 0067), which applies the same rules to the live membership and the stored amount; these functions
 * mirror it so callers and tests can reason about a request before it is stored.
 *
 * No database, network or environment access.
 */
import { ALWAYS_APPROVAL_BY_CATEGORY, requiresTransactionOwnerApproval } from '../runtime/always-approval.ts';
import type { TeamId } from './types.ts';

/** $1,000 in cents: the owner-only amount when a company has not set its own. */
export const DEFAULT_OWNER_ONLY_ABOVE_CENTS = 100_000;
/** Largest owner-only amount a company can set ($1 billion). Matches the CHECK in migration 0067. */
export const MAX_OWNER_ONLY_ABOVE_CENTS = 100_000_000_000;

export type TeamActionKind = 'routine' | 'money';
export type ApproverRequirement = 'owner_or_admin' | 'owner';
export type ApprovalAuthority = 'allowed' | 'owner_required' | 'forbidden';

export interface TeamActionInput {
  /** The team's id. A run's team may carry any id; only 'finance-admin' changes the class. */
  team: TeamId | string;
  toolId: string;
  /** The tool's effective access. Anything other than 'read' counts as a change. */
  access: unknown;
  params: Record<string, unknown>;
}

export interface TeamActionClass {
  kind: TeamActionKind;
  /** Why the action was classed this way, as a fixed phrase. */
  reason: 'read' | 'finance_team' | 'money_tool' | 'money_record' | 'routine';
  /** The amount the action concerns, in cents, when the call states one; otherwise null. */
  amountCents: number | null;
}

export type TeamActionDecision =
  | { mode: 'run_alone'; reason: TeamActionClass['reason'] }
  | { mode: 'needs_approval'; reason: TeamActionClass['reason']; amountCents: number | null; approver: ApproverRequirement };

/** Tool id prefixes whose records are money records. */
const MONEY_TOOL_PREFIXES = ['invoices.', 'payments.', 'refund_requests.', 'payment_plans.', 'purchase_orders.'] as const;
/** Parameters that tie a call to an invoice, a payment or an amount. */
const MONEY_PARAM_KEYS = ['invoiceId', 'invoice_id', 'paymentId', 'payment_id', 'amountCents', 'amount_cents'] as const;
const AMOUNT_KEYS = ['amountCents', 'amount_cents'] as const;
const MONEY_TOOLS: ReadonlySet<string> = new Set(ALWAYS_APPROVAL_BY_CATEGORY.money);

function ownValue(params: Record<string, unknown>, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(params, key);
  return descriptor !== undefined && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
}

const INVOICE_KEYS = ['invoiceId', 'invoice_id'] as const;
const PAYMENT_KEYS = ['paymentId', 'payment_id'] as const;

/**
 * The amount used to pick the approver from the call alone, in whole cents. Null when no amount is given, when it is
 * malformed, or when the call names an existing invoice or payment: then the stored record's amount governs, and only
 * the decision route can read it (team-approval-decisions.ts), so from the call alone the owner decides.
 */
export function teamAmountCents(params: unknown): number | null {
  return params !== null && typeof params === 'object' && !Array.isArray(params) ? amountOf(params as Record<string, unknown>) : null;
}

/**
 * The amount the call itself states: undefined when it states none, null when it is malformed, otherwise a
 * non-negative whole number of cents. When both keys are given they must agree; two different amounts are malformed.
 */
export function teamDeclaredAmountCents(params: Record<string, unknown>): number | null | undefined {
  let found: number | undefined;
  for (const key of AMOUNT_KEYS) {
    const value = ownValue(params, key);
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return null;
    if (found !== undefined && value !== found) return null;
    found = value;
  }
  return found;
}

/**
 * The invoice and payment a call names, each a string or null. Null overall when an id is not a non-empty string or
 * the two spellings of one id disagree, so the owner decides.
 */
export function teamMoneyRecordIds(params: Record<string, unknown>): { invoiceId: string | null; paymentId: string | null } | null {
  const pick = (keys: readonly string[]): string | null | false => {
    let found: string | null = null;
    for (const key of keys) {
      const value = ownValue(params, key);
      if (value === undefined) continue;
      if (typeof value !== 'string' || value === '' || value.length > 64) return false;
      if (found !== null && value !== found) return false;
      found = value;
    }
    return found;
  };
  const invoiceId = pick(INVOICE_KEYS);
  const paymentId = pick(PAYMENT_KEYS);
  return invoiceId === false || paymentId === false ? null : { invoiceId, paymentId };
}

function namesMoneyRecord(params: Record<string, unknown>): boolean {
  return [...INVOICE_KEYS, ...PAYMENT_KEYS].some((key) => ownValue(params, key) !== undefined);
}

function amountOf(params: Record<string, unknown>): number | null {
  if (namesMoneyRecord(params)) return null;
  return teamDeclaredAmountCents(params) ?? null;
}

/**
 * Routine or money. A read never asks. A change asks when it is the Finance Administration team's, when the tool
 * is a money tool, or when the call names an invoice, a payment or an amount. Everything else is routine.
 */
export function classifyTeamAction(input: TeamActionInput): TeamActionClass {
  const params = input.params !== null && typeof input.params === 'object' ? input.params : {};
  const amountCents = amountOf(params);
  if (input.access === 'read') return { kind: 'routine', reason: 'read', amountCents };
  if (requiresTransactionOwnerApproval(input.toolId)) return { kind: 'money', reason: 'money_tool', amountCents };
  if (input.team === 'finance-admin') return { kind: 'money', reason: 'finance_team', amountCents };
  if (MONEY_TOOLS.has(input.toolId) || MONEY_TOOL_PREFIXES.some((prefix) => input.toolId.startsWith(prefix))) {
    return { kind: 'money', reason: 'money_tool', amountCents };
  }
  if (MONEY_PARAM_KEYS.some((key) => ownValue(params, key) !== undefined)) return { kind: 'money', reason: 'money_record', amountCents };
  return { kind: 'routine', reason: 'routine', amountCents };
}

/** A stored owner-only amount, checked. Throws on anything that is not a whole number of cents in range. */
export function parseOwnerOnlyAboveCents(value: unknown): number {
  const numeric = typeof value === 'string' && /^\d{1,12}$/.test(value) ? Number(value) : value;
  if (typeof numeric !== 'number' || !Number.isSafeInteger(numeric) || numeric < 0 || numeric > MAX_OWNER_ONLY_ABOVE_CENTS) {
    throw new Error('Invalid owner-only approval amount');
  }
  return numeric;
}

/** Who may approve: the owner alone when the amount is unknown or above the company's amount. */
export function approverRequirement(amountCents: number | null, ownerOnlyAboveCents: number): ApproverRequirement {
  const limit = parseOwnerOnlyAboveCents(ownerOnlyAboveCents);
  if (amountCents === null || !Number.isSafeInteger(amountCents) || amountCents < 0) return 'owner';
  return amountCents > limit ? 'owner' : 'owner_or_admin';
}

/** Whether a member with this company role may decide a request with this requirement. */
export function approvalAuthority(role: unknown, requirement: ApproverRequirement): ApprovalAuthority {
  if (role === 'owner') return 'allowed';
  if (role !== 'admin') return 'forbidden';
  return requirement === 'owner_or_admin' ? 'allowed' : 'owner_required';
}

/** The decision for one team action: run alone, or ask and say who can approve. */
export function decideTeamAction(input: TeamActionInput, ownerOnlyAboveCents: number = DEFAULT_OWNER_ONLY_ABOVE_CENTS): TeamActionDecision {
  const action = classifyTeamAction(input);
  if (action.kind === 'routine') return { mode: 'run_alone', reason: action.reason };
  return {
    mode: 'needs_approval',
    reason: action.reason,
    amountCents: action.amountCents,
    approver: requiresTransactionOwnerApproval(input.toolId) ? 'owner' : approverRequirement(action.amountCents, ownerOnlyAboveCents),
  };
}
