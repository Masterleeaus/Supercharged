// First company for a new account (issue #697).
//
// createFirstCompany gives a user who belongs to no company their own company, with them as its owner,
// in one transaction:
//   1. lock the user row (SELECT ... FOR UPDATE), so two requests for the same user run one after the other;
//   2. if the user already has a membership, or a company in users.company_id from before memberships
//      existed, change nothing and return that company ("existing");
//   3. if an open invitation is waiting for the user's email, change nothing ("invited"): they were asked
//      to join a company, so they should not also get an empty one of their own. Once the invitation is
//      accepted they have a membership; if it expires or is cancelled, the next sign-in creates their company;
//   4. otherwise insert the company, the owner membership, set users.company_id (the last used company)
//      and write a company.created row to audit_logs, then commit ("created").
// A retry, a double-submit or a sign-in racing the registration therefore ends with exactly one company.
//
// Creating a second company for someone who already has one is not offered here (Post-MVP, see #697).
//
// No express or drizzle imports, so the same code runs in the route and in the real-Postgres tests.

import type { QueryClient } from "./company-membership-store";

export const COMPANY_NAME_MAX_LENGTH = 120;

export const LOCK_USER_SQL = `SELECT id, name, email, company, company_id::text AS "companyId"
 FROM users WHERE id = $1 FOR UPDATE`;

export const FIRST_MEMBERSHIP_SQL = `SELECT company_id::text AS "companyId" FROM user_company_memberships
 WHERE user_id = $1 ORDER BY created_at, company_id LIMIT 1`;

export const INVITATIONS_TABLE_SQL = `SELECT to_regclass('public.company_invitations') IS NOT NULL AS present`;

export const OPEN_INVITATION_SQL = `SELECT EXISTS (SELECT 1 FROM company_invitations
 WHERE email = lower($1) AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()) AS invited`;

export const INSERT_COMPANY_SQL = `INSERT INTO companies (name) VALUES ($1) RETURNING id::text AS id`;

export const INSERT_OWNER_SQL = `INSERT INTO user_company_memberships (user_id, company_id, role)
VALUES ($1, $2::uuid, 'owner')`;

export const SET_LAST_USED_COMPANY_SQL = `UPDATE users SET company_id = $2::uuid WHERE id = $1`;

export const AUDIT_COMPANY_CREATED_SQL = `INSERT INTO audit_logs
 (action, user_id, target_user_id, resource_type, resource_id, ip_address, user_agent, metadata, severity, company_id)
VALUES ('company.created', $1, $1, 'company', $2::text, $3, $4, $5::jsonb, 'info', $2::text::uuid)`;

export type FirstCompanyResult =
  | { status: "created"; companyId: string; name: string }
  | { status: "existing"; companyId: string }
  | { status: "invited" }
  | { status: "no_user" };

/** Trimmed company name, or null when the value is missing, not text, empty or too long. */
export function cleanCompanyName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.replace(/\s+/g, " ").trim();
  if (name.length === 0 || name.length > COMPANY_NAME_MAX_LENGTH) return null;
  return name;
}

/** The name used when the person did not give one: their profile company, else "<name>'s company". */
export function defaultCompanyName(user: { name?: unknown; company?: unknown }): string {
  const fromProfile = cleanCompanyName(user.company);
  if (fromProfile) return fromProfile;
  const person = typeof user.name === "string" ? user.name.replace(/\s+/g, " ").trim() : "";
  const base = person ? `${person}'s company` : "My company";
  return base.length > COMPANY_NAME_MAX_LENGTH ? base.slice(0, COMPANY_NAME_MAX_LENGTH).trim() : base;
}

export async function createFirstCompany(
  client: QueryClient,
  params: { userId: string; companyName?: string | null; ipAddress?: string | null; userAgent?: string | null },
): Promise<FirstCompanyResult> {
  await client.query("BEGIN");
  try {
    const locked = await client.query(LOCK_USER_SQL, [params.userId]);
    const user = locked.rows[0];
    if (!user) {
      await client.query("ROLLBACK");
      return { status: "no_user" };
    }

    const membership = await client.query(FIRST_MEMBERSHIP_SQL, [params.userId]);
    const existing = membership.rows[0]?.companyId ?? user.companyId;
    if (typeof existing === "string" && existing.length > 0) {
      await client.query("ROLLBACK");
      return { status: "existing", companyId: existing };
    }

    if (typeof user.email === "string" && user.email.length > 0) {
      const table = await client.query(INVITATIONS_TABLE_SQL);
      if (table.rows[0]?.present === true) {
        const open = await client.query(OPEN_INVITATION_SQL, [user.email]);
        if (open.rows[0]?.invited === true) {
          await client.query("ROLLBACK");
          return { status: "invited" };
        }
      }
    }

    const name = cleanCompanyName(params.companyName) ?? defaultCompanyName(user);
    const inserted = await client.query(INSERT_COMPANY_SQL, [name]);
    const companyId = String(inserted.rows[0].id);
    await client.query(INSERT_OWNER_SQL, [params.userId, companyId]);
    await client.query(SET_LAST_USED_COMPANY_SQL, [params.userId, companyId]);
    await client.query(AUDIT_COMPANY_CREATED_SQL, [
      params.userId,
      companyId,
      params.ipAddress ?? null,
      params.userAgent ? String(params.userAgent).slice(0, 500) : null,
      JSON.stringify({ name, role: "owner", reason: "first_company" }),
    ]);
    await client.query("COMMIT");
    return { status: "created", companyId, name };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // The original error matters more than a failed rollback; the pool discards a broken client.
    }
    throw error;
  }
}
