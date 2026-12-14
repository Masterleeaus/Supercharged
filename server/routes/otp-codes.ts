import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

// Email verification and password-reset codes (#471 phase 1).
// - Codes come from crypto.randomInt, not Math.random.
// - Only a keyed hash of the code is stored in otp_verifications.otp_code.
// - The check compares in constant time.
// The hash is bound to the email, so a stored value cannot be replayed for another address.

export const OTP_HASH_PREFIX = "otp1$";

function hashKey(env: NodeJS.ProcessEnv = process.env): string {
  return env.OTP_HASH_SECRET || env.JWT_SECRET || "";
}

/** A 6-digit code, 100000 to 999999, the same shape the emails always used. */
export function generateOtpCode(): string {
  return String(randomInt(100000, 1000000));
}

export function hashOtpCode(email: string, code: string, env: NodeJS.ProcessEnv = process.env): string {
  const digest = createHmac("sha256", hashKey(env))
    .update(`otp:v1:${email.trim().toLowerCase()}:${code}`)
    .digest("hex");
  return `${OTP_HASH_PREFIX}${digest}`;
}

function equalConstantTime(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    // Still spend one comparison so a length mismatch is not faster to detect.
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

/**
 * True when the presented code matches the stored value.
 * Rows written before this change hold the plain code; they expire within minutes of deploy,
 * and are still checked in constant time so a code sent just before the deploy keeps working.
 */
export function verifyOtpCode(params: {
  email: string;
  presented: unknown;
  stored: string | null | undefined;
  env?: NodeJS.ProcessEnv;
}): boolean {
  const { email, presented, stored, env } = params;
  if (!stored) return false;
  let code: string;
  if (typeof presented === "string") code = presented.trim();
  else if (typeof presented === "number" && Number.isSafeInteger(presented)) code = String(presented);
  else return false;
  if (!/^\d{6}$/.test(code)) return false;
  if (stored.startsWith(OTP_HASH_PREFIX)) {
    return equalConstantTime(hashOtpCode(email, code, env), stored);
  }
  return equalConstantTime(code, stored);
}
