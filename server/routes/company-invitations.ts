// Company invitations (#471 phase 3). Pure rules, no database.
//
// - The invite link carries a random 32-byte token. Only its SHA-256 hash is stored.
// - An invitation is single-use and expires after INVITATION_TTL_DAYS (default 7).
// - Accepting needs a signed-in account whose email matches the invitation. Accounts are never
//   linked or created just because an email matches: the person signs in (or registers and
//   verifies their email) and then accepts.
// - Company roles: owner, admin, member. Owners may invite admins or members; admins may invite members.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const COMPANY_ROLES = ["owner", "admin", "member"] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];
export const INVITABLE_ROLES: readonly CompanyRole[] = ["admin", "member"];
export const INVITATION_TTL_DAYS = 7;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normaliseEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}

export function isCompanyRole(value: unknown): value is CompanyRole {
  return typeof value === "string" && (COMPANY_ROLES as readonly string[]).includes(value);
}

export function hashInvitationToken(token: string): string {
  return createHash("sha256").update(`invite:v1:${token}`).digest("hex");
}

export function issueInvitationToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("hex");
  return { token, hash: hashInvitationToken(token) };
}

export function looksLikeInvitationToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export function invitationExpiry(now: Date, days = INVITATION_TTL_DAYS): Date {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

/** Who may invite whom. Null when allowed, otherwise the reason. */
export function inviteRefusal(inviterRole: unknown, invitedRole: unknown): string | null {
  if (!isCompanyRole(invitedRole) || !INVITABLE_ROLES.includes(invitedRole)) return "Pick admin or member";
  if (inviterRole === "owner") return null;
  if (inviterRole === "admin") return invitedRole === "member" ? null : "Only an owner can invite an admin";
  return "Only an owner or admin can invite people";
}

/** Who may see and cancel the company's invitations. */
export function canManageInvitations(role: unknown): boolean {
  return role === "owner" || role === "admin";
}

/** The user's role in one company, from their membership rows. Null when they are not a member. */
export function roleInCompany(
  memberships: ReadonlyArray<{ companyId: unknown; role?: unknown }>,
  companyId: unknown,
): CompanyRole | null {
  const row = memberships.find((m) => typeof companyId === "string" && m.companyId === companyId);
  return row && isCompanyRole(row.role) ? row.role : null;
}

/**
 * Who may set a company role directly: platform admins only (users.role "admin"). This is how owners are named,
 * because migration 0041 makes every existing membership a member. Null when allowed, otherwise the reason.
 */
export function roleChangeRefusal(platformRole: unknown, newRole: unknown): string | null {
  if (platformRole !== "admin") return "Only a platform admin can set company roles";
  if (!isCompanyRole(newRole)) return "Pick owner, admin or member";
  return null;
}

export interface InvitationRow {
  email: string;
  tokenHash: string;
  expiresAt: Date | string;
  acceptedAt?: Date | string | null;
  revokedAt?: Date | string | null;
}

export type AcceptDecision =
  | { ok: true }
  | { ok: false; status: 400 | 403 | 404 | 410; code: string; error: string };

/** Whether this signed-in user may accept this invitation now. */
export function acceptDecision(params: {
  invitation: InvitationRow | null | undefined;
  presentedToken: unknown;
  userEmail: unknown;
  now: Date;
}): AcceptDecision {
  const { invitation, presentedToken, userEmail, now } = params;
  if (!looksLikeInvitationToken(presentedToken)) {
    return { ok: false, status: 400, code: "INVALID_INVITATION", error: "This invitation link is not valid" };
  }
  if (!invitation) {
    return { ok: false, status: 404, code: "INVITATION_NOT_FOUND", error: "This invitation link is not valid" };
  }
  const given = Buffer.from(hashInvitationToken(presentedToken));
  const stored = Buffer.from(invitation.tokenHash);
  if (given.length !== stored.length || !timingSafeEqual(given, stored)) {
    return { ok: false, status: 404, code: "INVITATION_NOT_FOUND", error: "This invitation link is not valid" };
  }
  if (invitation.revokedAt) {
    return { ok: false, status: 410, code: "INVITATION_REVOKED", error: "This invitation was cancelled" };
  }
  if (invitation.acceptedAt) {
    return { ok: false, status: 410, code: "INVITATION_USED", error: "This invitation has already been used" };
  }
  if (now.getTime() >= new Date(invitation.expiresAt).getTime()) {
    return { ok: false, status: 410, code: "INVITATION_EXPIRED", error: "This invitation has expired. Ask for a new one." };
  }
  const email = normaliseEmail(userEmail);
  if (!email || email !== normaliseEmail(invitation.email)) {
    return {
      ok: false,
      status: 403,
      code: "INVITATION_EMAIL_MISMATCH",
      error: "Sign in with the email address the invitation was sent to",
    };
  }
  return { ok: true };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function invitationUrl(baseUrl: string, token: string): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `${base}/invite/${token}`;
}
