/**
 * Which company a user counts as "owning" a new record in, when the record's company is checked
 * against the session's company (#471, two-device follow-up from PR #634).
 *
 * users.company_id is only the company the user used last. With two devices signed in to different
 * companies, it matches one device and not the other, and inserts from the other device were refused
 * as a company mismatch. The session's company is the one the request is for, so when the user is a
 * member of it (user_company_memberships), that company is the owner value. Otherwise (no session
 * company, as in background jobs, or not a member) the stored company is used, so a request for a
 * company the user does not belong to still fails closed.
 */
import { and, eq, inArray } from "drizzle-orm";
import { users, userCompanyMemberships } from "../../../shared/schema";
import { isCompanyId } from "./tenant-context.ts";
import { pickUserOwnerCompany } from "./session-company.ts";

// Only the query builder calls used here; the real `db` from server/db.ts fits.
type Db = typeof import("../../db").db;

/** Owner company for each user id. Unknown users are absent from the map. */
export async function lookupUserOwnerCompanies(
  database: Db,
  userIds: Array<string | null | undefined>,
  sessionCompanyId?: string | null,
): Promise<Map<string, string | null>> {
  const ids = Array.from(new Set(userIds.filter((v): v is string => typeof v === "string" && v.length > 0)));
  const out = new Map<string, string | null>();
  if (ids.length === 0) return out;

  const rows = await database.select({ id: users.id, companyId: users.companyId }).from(users).where(inArray(users.id, ids));
  const members = new Set<string>();
  if (isCompanyId(sessionCompanyId)) {
    const m = await database
      .select({ userId: userCompanyMemberships.userId })
      .from(userCompanyMemberships)
      .where(and(eq(userCompanyMemberships.companyId, sessionCompanyId), inArray(userCompanyMemberships.userId, ids)));
    for (const r of m) members.add(r.userId);
  }
  for (const r of rows) {
    out.set(r.id, pickUserOwnerCompany({ sessionCompanyId, memberOfSession: members.has(r.id), storedCompanyId: r.companyId }));
  }
  return out;
}

/** Owner company for one user, or undefined when the user does not exist. */
export async function lookupUserOwnerCompany(
  database: Db,
  userId: string | null | undefined,
  sessionCompanyId?: string | null,
): Promise<string | null | undefined> {
  if (!userId) return undefined;
  const map = await lookupUserOwnerCompanies(database, [userId], sessionCompanyId);
  return map.has(userId) ? map.get(userId) : undefined;
}
