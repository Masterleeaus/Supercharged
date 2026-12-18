/**
 * Deciding an Agent Team's request (issue 489). Owner decisions, 16 December 2026: the company owner or an admin can
 * approve a team's request, and above the company's owner-only amount ($1,000 by default) only the owner can.
 *
 * One tenant transaction on the restricted role does all of it, so nothing can change between the check and the write:
 *   1. the request row is locked (FOR UPDATE) and must be a team request (context.teamId, set only by the tool
 *      registry), still pending and not past its deadline;
 *   2. the amount is read again from the stored request, so a resubmitted request is judged on the amount it now
 *      carries. When the request names an existing invoice or payment, that record's stored amount is read in the
 *      same transaction and the larger of it and any stated amount governs, so a small stated amount cannot hide a
 *      large invoice. An unknown or malformed amount, a malformed id or a record that cannot be read means only the
 *      owner can approve;
 *   3. public.team_approval_authority (migration 0067) checks the live membership and the stored owner-only amount.
 *      It takes the membership row FOR SHARE, so a demotion cannot commit until this decision has;
 *   4. the decision is written only when the check allows it, together with context.teamDecision, the record the tool
 *      registry requires before a team call may use the approval.
 * Saying no needs the same people but no amount: the owner or an admin can reject any team request.
 */
import { withTenant, type TenantPool, type TenantQueryClient } from '../../infrastructure/database/tenant-context.ts';
import { teamDeclaredAmountCents, teamMoneyRecordIds } from './team-permissions.ts';
import { requiresTransactionOwnerApproval } from '../runtime/always-approval.ts';

export type TeamDecision = 'approved' | 'rejected';

export type TeamDecisionResult =
  | { kind: 'decided'; approvalId: string; action: string; status: TeamDecision; amountCents: number | null; teamId: string }
  | { kind: 'not_found' }
  | { kind: 'not_team' }
  | { kind: 'not_pending'; status: string }
  | { kind: 'owner_required' }
  | { kind: 'forbidden' };

const ACTOR = /^[A-Za-z0-9][A-Za-z0-9_.@:-]{0,254}$/;
const APPROVAL_ID = /^[A-Za-z0-9-]{1,64}$/;
const MAX_REASON = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where a named record's amount is stored. Fixed names only; nothing here comes from the request. */
const STORED_AMOUNTS = {
  invoice: { table: 'public.service_invoices', sql: 'SELECT total_cents::bigint AS cents FROM public.service_invoices WHERE company_id = $1::uuid AND id = $2::uuid' },
  payment: {
    table: 'public.service_invoice_payments',
    sql: 'SELECT amount_cents::bigint AS cents FROM public.service_invoice_payments WHERE company_id = $1::uuid AND id = $2::uuid',
  },
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function teamIdOf(context: unknown): string | null {
  if (!isRecord(context)) return null;
  const value = context.teamId;
  return typeof value === 'string' && value.length > 0 && value.length <= 64 ? value : null;
}

/**
 * The amount that decides who may approve, in whole cents, or null when only the owner may. Reads the named invoice
 * or payment in the open transaction; the request's stated amount never lowers it.
 */
async function governingAmountCents(client: TenantQueryClient, companyId: string, params: unknown): Promise<number | null> {
  if (!isRecord(params)) return null;
  const declared = teamDeclaredAmountCents(params);
  if (declared === null) return null;
  const ids = teamMoneyRecordIds(params);
  if (ids === null) return null;
  const named: Array<[keyof typeof STORED_AMOUNTS, string]> = [];
  if (ids.invoiceId !== null) named.push(['invoice', ids.invoiceId]);
  if (ids.paymentId !== null) named.push(['payment', ids.paymentId]);
  if (named.length === 0) return declared ?? null;
  let amount = declared ?? 0;
  for (const [kind, id] of named) {
    if (!UUID.test(id)) return null;
    const store = STORED_AMOUNTS[kind];
    const present = (await client.query<{ present: boolean }>('SELECT to_regclass($1) IS NOT NULL AS present', [store.table])).rows[0]?.present;
    if (present !== true) return null;
    const rows = (await client.query<{ cents: unknown }>(store.sql, [companyId, id])).rows;
    if (rows.length !== 1) return null;
    const cents = typeof rows[0].cents === 'string' && /^\d{1,15}$/.test(rows[0].cents) ? Number(rows[0].cents) : rows[0].cents;
    if (typeof cents !== 'number' || !Number.isSafeInteger(cents) || cents < 0) return null;
    amount = Math.max(amount, cents);
  }
  return amount;
}

export interface TeamDecisionInput {
  companyId: string;
  approvalId: string;
  actorUserId: string;
  decision: TeamDecision;
  reason?: string;
  now?: Date;
}

export function createTeamApprovalDecisions(options: { pool: TenantPool; appRole?: string }) {
  const appRole = options.appRole ?? 'desk_app';

  return {
    async decide(input: TeamDecisionInput): Promise<TeamDecisionResult> {
      if (input.decision !== 'approved' && input.decision !== 'rejected') throw new TypeError('decision must be approved or rejected');
      if (typeof input.actorUserId !== 'string' || !ACTOR.test(input.actorUserId)) return { kind: 'forbidden' };
      if (typeof input.approvalId !== 'string' || !APPROVAL_ID.test(input.approvalId)) return { kind: 'not_found' };
      if (input.reason !== undefined && (typeof input.reason !== 'string' || input.reason.length > MAX_REASON)) {
        throw new TypeError('reason must be a string up to 500 chars');
      }
      const now = input.now ?? new Date();
      const decidedBy = `dashboard:${input.actorUserId}`;

      return withTenant(
        options.pool,
        input.companyId,
        async (client: TenantQueryClient): Promise<TeamDecisionResult> => {
          const found = await client.query<{ id: string; action: string; status: string; params: unknown; context: unknown; open: boolean }>(
            `SELECT id, action, status, params, context, (status = 'pending' AND expires_at > $3) AS open
               FROM approvals
              WHERE company_id = $1::uuid AND id = $2
                FOR UPDATE`,
            [input.companyId, input.approvalId, now],
          );
          if (found.rows.length !== 1) return { kind: 'not_found' };
          const row = found.rows[0];
          const teamId = teamIdOf(row.context);
          if (teamId === null) return { kind: 'not_team' };
          if (row.open !== true) return { kind: 'not_pending', status: row.status === 'pending' ? 'expired' : row.status };

          // Approving needs authority for the amount; saying no needs only owner or admin (amount 0 is always within).
          const amountCents = await governingAmountCents(client, input.companyId, row.params);
          // Migration 0067 treats null as owner-only and checks the live membership
          // in this transaction. Never let a small amount or a company threshold
          // delegate a transfer-shaped approval. Rejecting remains owner/admin.
          const checkedAmount = input.decision === 'approved' ? (requiresTransactionOwnerApproval(row.action) ? null : amountCents) : 0;
          const authority = (
            await client.query<{ authority: unknown }>('SELECT public.team_approval_authority($1::uuid,$2,$3::bigint) AS authority', [
              input.companyId,
              input.actorUserId,
              checkedAmount,
            ])
          ).rows[0]?.authority;
          if (authority === 'owner_required') return { kind: 'owner_required' };
          if (authority !== 'allowed') return { kind: 'forbidden' };

          const written = await client.query<{ id: string }>(
            `UPDATE approvals
                SET status = $3::text, decided_by = $4::text, decided_at = $5, decision_reason = $6, updated_at = $5,
                    context = COALESCE(context, '{}'::jsonb)
                      || jsonb_build_object('teamDecision', jsonb_build_object('approvalId', id::text, 'decision', $3::text, 'by', $4::text))
              WHERE company_id = $1::uuid AND id = $2 AND status = 'pending' AND expires_at > $5
              RETURNING id`,
            [input.companyId, input.approvalId, input.decision, decidedBy, now, input.reason ?? null],
          );
          if (written.rows.length !== 1) return { kind: 'not_pending', status: row.status };
          return { kind: 'decided', approvalId: row.id, action: row.action, status: input.decision, amountCents, teamId };
        },
        { appRole },
      );
    },
  };
}
