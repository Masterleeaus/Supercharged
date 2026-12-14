// Refresh token rotation (#471 phase 6).
//
// Every successful refresh replaces the stay-signed-in token with a new one. The old row is kept, marked
// not valid, with last_used_at set to the moment it was replaced. Every other way a token ends (sign-out,
// sign out everywhere, password change or reset, switch company, expiry) deletes the row. So a row that
// exists but is not valid can only be a token that was already replaced.
//
// Presenting a replaced token again means either a second browser tab refreshed at the same moment, or
// someone holds a copy of the token. Within a short grace window we treat it as the tab race and give an
// access token without a new refresh token (the browser already holds the newer cookie). After the window
// we treat it as a stolen copy and sign the user out on every device.

export const REFRESH_REUSE_GRACE_MS = 30_000;

export type RefreshTokenState =
  | "missing" // no such token
  | "expired" // past its expiry
  | "active" // valid: rotate it
  | "concurrent" // replaced a moment ago: likely a second tab, give an access token only
  | "reused"; // replaced earlier: treat as stolen, sign out everywhere

export interface RefreshTokenFacts {
  isValid: boolean;
  expiresAt: Date;
  lastUsedAt: Date | null;
}

export function classifyRefreshToken(
  record: RefreshTokenFacts | null,
  now: Date,
  graceMs: number = REFRESH_REUSE_GRACE_MS,
): RefreshTokenState {
  if (!record) return "missing";
  if (now.getTime() > record.expiresAt.getTime()) return "expired";
  if (record.isValid) return "active";
  const replacedAt = record.lastUsedAt?.getTime();
  if (replacedAt !== undefined && now.getTime() - replacedAt >= 0 && now.getTime() - replacedAt <= graceMs) {
    return "concurrent";
  }
  return "reused";
}
