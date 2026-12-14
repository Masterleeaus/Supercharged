// Company membership writes that must be all-or-nothing (#471 phase 3).
//
// Each function takes one dedicated database client (a pg PoolClient in the app, a pg Client in the
// real-Postgres tests) and runs its statements in a single transaction:
//
// - acceptInvitationAtomically: claims the invitation (only while it is still open and unexpired) and adds
//   the membership together. If the membership insert fails, the claim rolls back and the invitation can
//   still be used.
// - setCompanyRoleAudited: locks the membership, changes its role and writes a company_role_changes row
//   (actor, company, target user, old role, new role) together. No role change is stored without its record.
//
// No express or drizzle imports, so the same code runs in the route and in the tests.

import type { CompanyRole } from "./company-invitations";

export interface QueryClient {
  query(text: string, params?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
}

async function inTransaction<T>(client: QueryClient, work: () => Promise<{ commit: boolean; value: T }>): Promise<T> {
  await client.query("BEGIN");
  try {
    const { commit, value } = await work();
    await client.query(commit ? "COMMIT" : "ROLLBACK");
    return value;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // The original error matters more than a failed rollback; the pool discards a broken client.
    }
    throw error;
  }
}

export const CLAIM_INVITATION_SQL = `UPDATE company_invitations
   SET accepted_at = now(), accepted_by = $2
 WHERE id = $1::uuid AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
 RETURNING company_id::text AS "companyId", role`;

export const ADD_MEMBERSHIP_SQL = `INSERT INTO user_company_memberships (user_id, company_id, role)
VALUES ($1, $2::uuid, $3)
ON CONFLICT (user_id, company_id) DO NOTHING`;

export type AcceptResult = { status: "joined"; companyId: string; role: string } | { status: "used" };

export async function acceptInvitationAtomically(
  client: QueryClient,
  params: { invitationId: string; userId: string },
): Promise<AcceptResult> {
  return inTransaction<AcceptResult>(client, async () => {
    const claimed = await client.query(CLAIM_INVITATION_SQL, [params.invitationId, params.userId]);
    const row = claimed.rows[0];
    if (!row) return { commit: false, value: { status: "used" } };
    const companyId = String(row.companyId);
    const role = String(row.role);
    await client.query(ADD_MEMBERSHIP_SQL, [params.userId, companyId, role]);
    return { commit: true, value: { status: "joined", companyId, role } };
  });
}

export const LOCK_MEMBERSHIP_SQL = `SELECT role FROM user_company_memberships
 WHERE user_id = $1 AND company_id = $2::uuid
 FOR UPDATE`;

export const UPDATE_ROLE_SQL = `UPDATE user_company_memberships SET role = $3
 WHERE user_id = $1 AND company_id = $2::uuid`;

export const RECORD_ROLE_CHANGE_SQL = `INSERT INTO company_role_changes
  (company_id, target_user_id, actor_user_id, old_role, new_role)
VALUES ($1::uuid, $2, $3, $4, $5)
RETURNING id::text AS id`;

export type RoleChangeResult =
  | { status: "changed"; oldRole: string; newRole: CompanyRole; recordId: string }
  | { status: "not_member" };

export async function setCompanyRoleAudited(
  client: QueryClient,
  params: { actorUserId: string; companyId: string; targetUserId: string; newRole: CompanyRole },
): Promise<RoleChangeResult> {
  return inTransaction<RoleChangeResult>(client, async () => {
    const locked = await client.query(LOCK_MEMBERSHIP_SQL, [params.targetUserId, params.companyId]);
    const current = locked.rows[0];
    if (!current) return { commit: false, value: { status: "not_member" } };
    const oldRole = String(current.role);
    await client.query(UPDATE_ROLE_SQL, [params.targetUserId, params.companyId, params.newRole]);
    const recorded = await client.query(RECORD_ROLE_CHANGE_SQL, [
      params.companyId,
      params.targetUserId,
      params.actorUserId,
      oldRole,
      params.newRole,
    ]);
    const recordId = String(recorded.rows[0]?.id ?? "");
    return { commit: true, value: { status: "changed", oldRole, newRole: params.newRole, recordId } };
  });
}
