/**
 * Agent Team requests on the approvals screen (issue 489). Pure helpers only, so they can be
 * tested without the browser. Network calls live in approvals-api.ts.
 *
 * Server contract (approval-routes.ts):
 *   POST /api/approvals/:id/team-approve  { reason? } -> { approval }
 *   POST /api/approvals/:id/team-reject   { reason? } -> { approval }
 *   GET  /api/approvals/team-limit                     -> { limit: { ownerOnlyAboveCents, revision } }
 *   PUT  /api/approvals/team-limit  { ownerOnlyAboveCents, expectedRevision } -> { limit }
 * Refusals carry a stable `code` (owner_required, forbidden, not_found, not_team, not_pending,
 * conflict, invalid). The server decides who may act; the screen only explains the answer.
 */

export const TEAM_LIMIT_PATH = "/api/approvals/team-limit";

/** Largest amount the server accepts for the owner-only limit, in cents ($1,000,000,000). */
export const MAX_OWNER_ONLY_ABOVE_CENTS = 100_000_000_000;

const ID = /^[A-Za-z0-9-]{1,64}$/; // matches the server route's id pattern

export function teamDecisionPath(id: string, decision: "approve" | "reject"): string {
  if (typeof id !== "string" || !ID.test(id)) throw new Error("Invalid approval id");
  return `/api/approvals/${encodeURIComponent(id)}/team-${decision}`;
}

export interface TeamLimit {
  ownerOnlyAboveCents: number;
  /** Null until the company saves its own amount; the default then applies. */
  revision: number | null;
}

/** Reads the server's limit answer, refusing anything malformed rather than guessing. */
export function parseTeamLimit(body: unknown): TeamLimit {
  const limit = body && typeof body === "object" ? (body as { limit?: unknown }).limit : undefined;
  if (!limit || typeof limit !== "object") throw new Error("Malformed team limit");
  const { ownerOnlyAboveCents, revision } = limit as Record<string, unknown>;
  if (typeof ownerOnlyAboveCents !== "number" || !Number.isSafeInteger(ownerOnlyAboveCents) ||
      ownerOnlyAboveCents < 0 || ownerOnlyAboveCents > MAX_OWNER_ONLY_ABOVE_CENTS) {
    throw new Error("Malformed team limit");
  }
  if (revision === null) return { ownerOnlyAboveCents, revision: null };
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) {
    throw new Error("Malformed team limit");
  }
  return { ownerOnlyAboveCents, revision };
}

/**
 * Turns what a person typed ("1,000", "$2500.50", "750") into whole cents.
 * Returns null for anything that is not a plain amount with at most two decimals,
 * so a typo never becomes a different limit.
 */
export function dollarsToCents(text: string): number | null {
  if (typeof text !== "string") return null;
  // Whole dollars are plain digits or correctly grouped in threes ("1,000", "12,500,000"), checked before any comma
  // is removed, so a slip like "1,00" or "2,50.00" is refused rather than read as $100 or $250.
  const match = /^(\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?$/.exec(text.trim().replace(/^\$/, ""));
  if (!match) return null;
  const whole = match[1].replace(/,/g, "");
  const fraction = match[2] ?? "";
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents <= MAX_OWNER_ONLY_ABOVE_CENTS ? cents : null;
}

/**
 * Cache key for the owner-only amount, bound to the active company and the signed-in user, so a cached amount or
 * a pending save from one company or session is never shown or applied under another.
 */
export function teamLimitQueryKey(companyId: string, actorId: string): readonly ["approvals", "team-limit", string, string] {
  if (typeof companyId !== "string" || companyId === "" || typeof actorId !== "string" || actorId === "") {
    throw new TypeError("Team limit needs the active company and user");
  }
  return ["approvals", "team-limit", companyId, actorId] as const;
}

/** "$1,000" or "$2,500.50"; whole dollars drop the cents. */
export function formatCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) return "";
  const whole = Math.floor(cents / 100).toLocaleString("en-US");
  const part = cents % 100;
  return part === 0 ? `$${whole}` : `$${whole}.${String(part).padStart(2, "0")}`;
}

export type TeamRefusal =
  | "ownerRequired"
  | "forbidden"
  | "notFound"
  | "notTeam"
  | "notPending"
  | "conflict"
  | "invalid"
  | "unknown";

const CODES: Record<string, TeamRefusal> = {
  owner_required: "ownerRequired",
  forbidden: "forbidden",
  not_found: "notFound",
  not_team: "notTeam",
  not_pending: "notPending",
  conflict: "conflict",
  invalid: "invalid",
};

/** Which plain message to show for a refused team request, from the server's stable code. */
export function teamRefusalOf(error: unknown): TeamRefusal {
  const data = error && typeof error === "object" ? (error as { data?: unknown }).data : undefined;
  const code = data && typeof data === "object" ? (data as { code?: unknown }).code : undefined;
  return typeof code === "string" && Object.hasOwn(CODES, code) ? CODES[code] : "unknown";
}

const TEAM_NAMES = new Set(["sales", "operations", "finance-admin"]);

/** i18n key for the team's display name; teams outside the MVP three use a generic label. */
export function teamNameKey(teamId: string): string {
  return TEAM_NAMES.has(teamId) ? `approvals.team.names.${teamId}` : "approvals.team.names.other";
}

/** The amount a team request asks to move, from its redacted arguments, when it states one plainly. */
export function teamRequestAmountCents(args: Record<string, unknown> | null): number | null {
  if (!args) return null;
  const a = args.amountCents;
  const b = args.amount_cents;
  const ok = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  if (a !== undefined && b !== undefined) return ok(a) && a === b ? (a as number) : null;
  const value = a !== undefined ? a : b;
  return ok(value) ? (value as number) : null;
}
