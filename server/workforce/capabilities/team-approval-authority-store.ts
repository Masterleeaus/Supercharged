/**
 * Live Agent Team approval authority (issue 489, migration 0067). Every call opens its own tenant transaction
 * on the restricted role, so row-level security and the SQL functions pin the company:
 * - check: may this member decide a team request for this amount right now ('allowed', 'owner_required' or
 *   'forbidden'), from the live membership and the stored owner-only amount;
 * - read: the company's owner-only amount (owner or admin only), or the $1,000 default when none is stored;
 * - set: the owner changes the amount, with a revision check and an audit receipt.
 * Not mounted to a route or a run yet.
 */
import { withTenant, type TenantPool, type TenantQueryClient } from '../../infrastructure/database/tenant-context.ts';
import { DEFAULT_OWNER_ONLY_ABOVE_CENTS, parseOwnerOnlyAboveCents, type ApprovalAuthority } from './team-permissions.ts';

export type TeamApprovalErrorCode = 'forbidden' | 'conflict' | 'invalid';
export class TeamApprovalError extends Error {
  readonly code: TeamApprovalErrorCode;
  constructor(code: TeamApprovalErrorCode) {
    super(code);
    this.name = 'TeamApprovalError';
    this.code = code;
  }
}

export interface OwnerOnlyAmount {
  ownerOnlyAboveCents: number;
  /** Null while the company uses the default and has no stored row. */
  revision: number | null;
}

const ACTOR = /^[A-Za-z0-9][A-Za-z0-9_.@:-]{0,254}$/;

function sqlCode(error: unknown): string | undefined {
  const code = error !== null && typeof error === 'object' ? (error as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : undefined;
}

function mapError(error: unknown): never {
  switch (sqlCode(error)) {
    case '42501':
      throw new TeamApprovalError('forbidden');
    case '40001':
    case '23505':
      throw new TeamApprovalError('conflict');
    case '22023':
    case '23514':
      throw new TeamApprovalError('invalid');
    default:
      throw error;
  }
}

function checkActor(actorUserId: unknown): string {
  if (typeof actorUserId !== 'string' || !ACTOR.test(actorUserId)) throw new TeamApprovalError('invalid');
  return actorUserId;
}

function checkAmount(amountCents: unknown): number | null {
  if (amountCents === null) return null;
  if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents < 0) throw new TeamApprovalError('invalid');
  return amountCents;
}

export function createTeamApprovalAuthority(options: { pool: TenantPool; appRole?: string }) {
  const appRole = options.appRole ?? 'desk_app';
  const run = <T>(companyId: string, work: (client: TenantQueryClient) => Promise<T>): Promise<T> =>
    withTenant(options.pool, companyId, work, { appRole }).catch(mapError);

  return {
    async check(companyId: string, actorUserId: string, amountCents: number | null): Promise<ApprovalAuthority> {
      const actor = checkActor(actorUserId);
      const amount = checkAmount(amountCents);
      return run(companyId, async (client) => {
        const { rows } = await client.query<{ authority: unknown }>(
          'SELECT public.team_approval_authority($1::uuid,$2,$3::bigint) AS authority',
          [companyId, actor, amount],
        );
        const authority = rows.length === 1 ? rows[0].authority : undefined;
        return authority === 'allowed' || authority === 'owner_required' ? authority : 'forbidden';
      });
    },

    async read(companyId: string, actorUserId: string): Promise<OwnerOnlyAmount> {
      const actor = checkActor(actorUserId);
      return run(companyId, async (client) => {
        const role = (await client.query<{ role: unknown }>('SELECT public.business_actor_role($1::uuid,$2) AS role', [companyId, actor])).rows;
        if (role.length !== 1 || (role[0].role !== 'owner' && role[0].role !== 'admin')) throw new TeamApprovalError('forbidden');
        const { rows } = await client.query<{ owner_only_above_cents: unknown; revision: unknown }>(
          'SELECT owner_only_above_cents, revision FROM public.company_team_approval_limits WHERE company_id = $1',
          [companyId],
        );
        if (rows.length === 0) return { ownerOnlyAboveCents: DEFAULT_OWNER_ONLY_ABOVE_CENTS, revision: null };
        return { ownerOnlyAboveCents: parseOwnerOnlyAboveCents(rows[0].owner_only_above_cents), revision: Number(rows[0].revision) };
      });
    },

    async set(companyId: string, actorUserId: string, ownerOnlyAboveCents: number, expectedRevision: number | null): Promise<OwnerOnlyAmount> {
      const actor = checkActor(actorUserId);
      let cents: number;
      try {
        cents = parseOwnerOnlyAboveCents(ownerOnlyAboveCents);
      } catch {
        throw new TeamApprovalError('invalid');
      }
      if (expectedRevision !== null && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)) throw new TeamApprovalError('invalid');
      return run(companyId, async (client) => {
        const { rows } = await client.query<{ owner_only_above_cents: unknown; revision: unknown }>(
          'SELECT owner_only_above_cents, revision FROM public.set_team_owner_approval_limit($1::uuid,$2,$3::bigint,$4::integer)',
          [companyId, actor, cents, expectedRevision],
        );
        if (rows.length !== 1) throw new TeamApprovalError('conflict');
        return { ownerOnlyAboveCents: parseOwnerOnlyAboveCents(rows[0].owner_only_above_cents), revision: Number(rows[0].revision) };
      });
    },
  };
}
