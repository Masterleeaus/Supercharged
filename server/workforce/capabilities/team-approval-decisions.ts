/**
 * Deciding an Agent Team's request (issue 489). Owner decisions, 16 December 2026: the company owner or an admin can
 * approve a team's request, and above the company's owner-only amount ($1,000 by default) only the owner can.
 *
 * One tenant transaction on the restricted role does all of it, so nothing can change between the check and the write:
 *   1. the request row is locked (FOR UPDATE) and must be a team request (context.teamId, set only by the tool
 *      registry), still pending and not past its deadline;
 *   2. the amount is read again from the stored request, so a resubmitted request is judged on the amount it now
 *      carries. An unknown or malformed amount means only the owner can approve;
 *   3. public.team_approval_authority (migration 0067) checks the live membership and the stored owner-only amount.
 *      It takes the membership row FOR SHARE, so a demotion cannot commit until this decision has;
 *   4. the decision is written only when the check allows it.
 * Saying no needs the same people but no amount: the owner or an admin can reject any team request.
 */
import { withTenant, type TenantPool, type TenantQueryClient } from '../../infrastructure/database/tenant-context.ts';
import { teamAmountCents } from './team-permissions.ts';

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function teamIdOf(context: unknown): string | null {
  if (!isRecord(context)) return null;
  const value = context.teamId;
  return typeof value === 'string' && value.length > 0 && value.length <= 64 ? value : null;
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
          const amountCents = teamAmountCents(row.params);
          const checkedAmount = input.decision === 'approved' ? amountCents : 0;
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
                SET status = $3, decided_by = $4, decided_at = $5, decision_reason = $6, updated_at = $5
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
