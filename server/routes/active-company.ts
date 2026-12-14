// Which company a sign-in acts for (#471 phase 2).
//
// user_company_memberships (migration 0017) is the list of companies a user may act for.
// users.company_id is kept as the company the user last used: it is the default at the next
// sign-in, and the code that still reads users.company_id follows the latest switch.
//
// A user with no membership rows at all keeps today's behaviour: their users.company_id, if any.
// Once a user has membership rows, only those companies are allowed.
//
// Pure functions, no database, so the rules can be tested on their own.

const COMPANY_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface MembershipRow {
  companyId: unknown;
  role?: unknown;
  createdAt?: Date | string | null;
}

export function normaliseCompanyId(value: unknown): string | null {
  return typeof value === "string" && COMPANY_ID.test(value.trim()) ? value.trim().toLowerCase() : null;
}

/** Valid, distinct company ids, oldest membership first (ties by id), so the result is stable. */
export function membershipCompanyIds(memberships: Iterable<MembershipRow>): string[] {
  const firstSeen = new Map<string, number>();
  for (const row of memberships) {
    const id = normaliseCompanyId(row.companyId);
    if (!id) continue;
    const at = row.createdAt ? new Date(row.createdAt).getTime() : 0;
    const time = Number.isFinite(at) ? at : 0;
    const known = firstSeen.get(id);
    if (known === undefined || time < known) firstSeen.set(id, time);
  }
  return [...firstSeen.entries()]
    .sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([id]) => id);
}

/** True when the user may act for companyId. */
export function canUseCompany(params: {
  memberships: Iterable<MembershipRow>;
  lastUsed: unknown;
  companyId: unknown;
}): boolean {
  const target = normaliseCompanyId(params.companyId);
  if (!target) return false;
  const ids = membershipCompanyIds(params.memberships);
  if (ids.length === 0) return target === normaliseCompanyId(params.lastUsed);
  return ids.includes(target);
}

/**
 * The company a new sign-in acts for: the last one used when still allowed, otherwise the
 * oldest membership. Null when the user has no company.
 */
export function chooseActiveCompany(params: {
  memberships: Iterable<MembershipRow>;
  lastUsed: unknown;
}): string | null {
  const ids = membershipCompanyIds(params.memberships);
  const lastUsed = normaliseCompanyId(params.lastUsed);
  if (ids.length === 0) return lastUsed;
  if (lastUsed && ids.includes(lastUsed)) return lastUsed;
  return ids[0];
}

/**
 * What a refresh does. A refresh token bound to a company keeps that company and is refused
 * once the user may no longer act for it. A token from before this change (no company) gets the
 * company a new sign-in would get.
 */
export function refreshCompanyDecision(params: {
  memberships: Iterable<MembershipRow>;
  lastUsed: unknown;
  tokenCompanyId: unknown;
}): { ok: true; companyId: string | null; bindToken: boolean } | { ok: false } {
  const memberships = [...params.memberships];
  const bound = normaliseCompanyId(params.tokenCompanyId);
  if (bound) {
    return canUseCompany({ memberships, lastUsed: params.lastUsed, companyId: bound })
      ? { ok: true, companyId: bound, bindToken: false }
      : { ok: false };
  }
  const companyId = chooseActiveCompany({ memberships, lastUsed: params.lastUsed });
  return { ok: true, companyId, bindToken: companyId !== null };
}
