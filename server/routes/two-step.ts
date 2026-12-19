// Two-step login (#471 phase 4). Pure rules, no database.
//
// - Authenticator-app codes follow RFC 6238 (TOTP): HMAC-SHA1, 6 digits, 30-second steps, built on
//   node:crypto with no extra package. A code is accepted for the current step or one step either side,
//   and never for a step at or before the last one used, so a code cannot be replayed.
// - The shared secret is 20 random bytes, shown to the user once as base32 and an otpauth:// link, and
//   stored encrypted with CREDENTIAL_ENCRYPTION_KEY (server/utils/credential-crypto.ts).
// - Backup codes: ten single-use codes of 10 characters from an unambiguous alphabet. Only SHA-256 hashes
//   are stored, so a database copy cannot be used to sign in.
// - After a correct password, a user who needs a second step gets a short-lived challenge token (random,
//   stored hashed, 5 minutes, at most 5 tries, single use) instead of a session.
// - Two-step is optional for everyone and required for platform admins. It fails closed: when the encryption
//   key is missing, a platform admin without working two-step gets no session at all. The only way past
//   that is a time-limited, audited break-glass setting (TWO_STEP_ADMIN_BREAK_GLASS_UNTIL, at most 24 hours
//   ahead). See docs/TWO_STEP_LOGIN.md.

import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { PLATFORM_UI_NAME } from "../../shared/brand.ts";

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
export const TOTP_WINDOW = 1;
export const SECRET_BYTES = 20;
export const BACKUP_CODE_COUNT = 10;
export const BACKUP_CODE_LENGTH = 10;
export const CHALLENGE_TTL_SECONDS = 5 * 60;
export const CHALLENGE_MAX_ATTEMPTS = 5;
export const TOTP_ISSUER = PLATFORM_UI_NAME;

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
// No 0/O, 1/I/L, so codes read back clearly.
const BACKUP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.replace(/[\s=-]/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error("two-step: secret is not base32");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(SECRET_BYTES));
}

export function stepAt(now: Date): number {
  return Math.floor(now.getTime() / 1000 / TOTP_STEP_SECONDS);
}

export function totpForStep(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, "0");
}

export function normaliseTotpCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.replace(/\s/g, "");
  return /^\d{6}$/.test(code) ? code : null;
}

function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Checks a 6-digit code. Returns the matched step, or null. lastUsedStep blocks replay: a step at or
 * before it is never accepted, even inside the window.
 */
export function verifyTotp(params: { secret: string; code: unknown; now: Date; lastUsedStep?: number | null }): number | null {
  const code = normaliseTotpCode(params.code);
  if (!code) return null;
  const current = stepAt(params.now);
  for (let offset = -TOTP_WINDOW; offset <= TOTP_WINDOW; offset += 1) {
    const step = current + offset;
    if (params.lastUsedStep != null && step <= params.lastUsedStep) continue;
    if (sameText(totpForStep(params.secret, step), code)) return step;
  }
  return null;
}

export function otpauthUri(accountEmail: string, secret: string, issuer = TOTP_ISSUER): string {
  const label = encodeURIComponent(`${issuer}:${accountEmail}`);
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export function normaliseBackupCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  if (code.length !== BACKUP_CODE_LENGTH) return null;
  for (const char of code) if (!BACKUP_ALPHABET.includes(char)) return null;
  return code;
}

export function hashBackupCode(code: string): string {
  return createHash("sha256").update(`supercharged-backup:${code}`).digest("hex");
}

/** Codes are shown once, as XXXXX-XXXXX. Only the hashes are stored. */
export function generateBackupCodes(count = BACKUP_CODE_COUNT): { codes: string[]; hashes: string[] } {
  const codes: string[] = [];
  const seen = new Set<string>();
  while (codes.length < count) {
    let code = "";
    for (let i = 0; i < BACKUP_CODE_LENGTH; i += 1) code += BACKUP_ALPHABET[randomInt(BACKUP_ALPHABET.length)];
    if (seen.has(code)) continue;
    seen.add(code);
    codes.push(code);
  }
  return {
    codes: codes.map((code) => `${code.slice(0, 5)}-${code.slice(5)}`),
    hashes: codes.map(hashBackupCode),
  };
}

export function hashChallengeToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function issueChallengeToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("hex");
  return { token, hash: hashChallengeToken(token) };
}

export function looksLikeChallengeToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export function challengeExpiry(now: Date): Date {
  return new Date(now.getTime() + CHALLENGE_TTL_SECONDS * 1000);
}

export type TwoStepRequirement = "none" | "verify" | "enrol" | "closed" | "break_glass";

export const BREAK_GLASS_ENV = "TWO_STEP_ADMIN_BREAK_GLASS_UNTIL";
export const BREAK_GLASS_MAX_HOURS = 24;

/**
 * True only while TWO_STEP_ADMIN_BREAK_GLASS_UNTIL holds a valid time that is in the future and no more than
 * 24 hours ahead. A missing, malformed, past or too-distant value means no break-glass, so a forgotten
 * setting expires by itself and cannot be left on for weeks.
 */
export function breakGlassActive(value: unknown, now: Date): boolean {
  if (typeof value !== "string" || value.trim() === "") return false;
  const until = Date.parse(value.trim());
  if (!Number.isFinite(until)) return false;
  const ahead = until - now.getTime();
  return ahead > 0 && ahead <= BREAK_GLASS_MAX_HOURS * 3600 * 1000;
}

/**
 * What a correct password leads to.
 * - verify: two-step is on for this account, so a code is needed (a backup code works even without the key).
 * - enrol: a platform admin without two-step must set it up before getting a session.
 * - closed: a platform admin without two-step, and the server cannot run two-step (no key). No session.
 * - break_glass: as closed, but an operator has switched on time-limited break-glass. Session, audited.
 * - none: an ordinary user without two-step. A session is issued straight away; nobody else is forced to enrol.
 */
export function twoStepRequirement(params: {
  platformRole: unknown;
  enabled: boolean;
  configured: boolean;
  breakGlass?: boolean;
}): TwoStepRequirement {
  if (params.enabled) return "verify";
  if (params.platformRole !== "admin") return "none";
  if (params.configured) return "enrol";
  return params.breakGlass ? "break_glass" : "closed";
}

/**
 * Whether a refresh token may mint a new access token. A platform admin without two-step on gets no new
 * access token (an older session, or a user promoted to admin after signing in), except under break-glass
 * while the server cannot run two-step. They sign in again and go through enrolment.
 */
export function refreshAllowed(params: { platformRole: unknown; enabled: boolean; configured: boolean; breakGlass?: boolean }): boolean {
  if (params.platformRole !== "admin" || params.enabled) return true;
  return !params.configured && params.breakGlass === true;
}

/** Platform admins cannot turn two-step off for themselves. */
export function disableRefusal(platformRole: unknown): string | null {
  return platformRole === "admin" ? "Two-step login is required for platform admins" : null;
}
