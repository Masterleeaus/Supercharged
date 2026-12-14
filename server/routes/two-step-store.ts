// Two-step login storage (#471 phase 4). Tables: migrations/0042_user_two_step.sql.
//
// Each function takes one database client (a pg PoolClient in the app, a pg Client in the real-Postgres
// tests). Writes that must be all-or-nothing run in one transaction. Every check that guards a sign-in is
// a single conditional UPDATE, so two requests racing with the same code, backup code or challenge cannot
// both succeed.

import type { QueryClient } from "./company-membership-store.ts";
import { CHALLENGE_MAX_ATTEMPTS } from "./two-step.ts";

/** What a challenge token is for. */
export type ChallengePurpose = "verify" | "enrol";

async function inTransaction<T>(client: QueryClient, work: () => Promise<T>): Promise<T> {
  await client.query("BEGIN");
  try {
    const value = await work();
    await client.query("COMMIT");
    return value;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Keep the original error.
    }
    throw error;
  }
}

export interface TwoStepRecord {
  enabled: boolean;
  secretEncrypted: string;
  lastUsedStep: number | null;
}

export async function getTwoStep(client: QueryClient, userId: string): Promise<TwoStepRecord | null> {
  const { rows } = await client.query(
    `SELECT secret_encrypted AS "secretEncrypted", confirmed_at IS NOT NULL AS enabled, last_used_step AS "lastUsedStep"
       FROM user_two_step WHERE user_id = $1`,
    [userId],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    enabled: row.enabled === true,
    secretEncrypted: String(row.secretEncrypted),
    lastUsedStep: row.lastUsedStep == null ? null : Number(row.lastUsedStep),
  };
}

/** Stores a new, not yet confirmed secret. Refuses when two-step is already on. */
export async function startSetup(client: QueryClient, userId: string, secretEncrypted: string): Promise<"started" | "already_enabled"> {
  const { rows } = await client.query(
    `INSERT INTO user_two_step (user_id, secret_encrypted) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET secret_encrypted = EXCLUDED.secret_encrypted, last_used_step = NULL, updated_at = now()
       WHERE user_two_step.confirmed_at IS NULL
     RETURNING user_id`,
    [userId, secretEncrypted],
  );
  return rows.length > 0 ? "started" : "already_enabled";
}

/** Turns two-step on with the step of the code that proved the app works, and stores fresh backup codes. */
export async function confirmSetup(
  client: QueryClient,
  userId: string,
  step: number,
  backupHashes: string[],
): Promise<"enabled" | "not_pending"> {
  return inTransaction(client, async () => {
    const { rows } = await client.query(
      `UPDATE user_two_step SET confirmed_at = now(), last_used_step = $2, updated_at = now()
        WHERE user_id = $1 AND confirmed_at IS NULL
        RETURNING user_id`,
      [userId, step],
    );
    if (rows.length === 0) return "not_pending";
    await writeBackupCodes(client, userId, backupHashes);
    return "enabled";
  });
}

async function writeBackupCodes(client: QueryClient, userId: string, hashes: string[]): Promise<void> {
  await client.query(`DELETE FROM user_two_step_backup_codes WHERE user_id = $1`, [userId]);
  for (const hash of hashes) {
    await client.query(`INSERT INTO user_two_step_backup_codes (user_id, code_hash) VALUES ($1, $2)`, [userId, hash]);
  }
}

/** Replaces every backup code. Only for an account with two-step on. */
export async function replaceBackupCodes(client: QueryClient, userId: string, hashes: string[]): Promise<"replaced" | "not_enabled"> {
  return inTransaction(client, async () => {
    const { rows } = await client.query(
      `SELECT 1 FROM user_two_step WHERE user_id = $1 AND confirmed_at IS NOT NULL FOR UPDATE`,
      [userId],
    );
    if (rows.length === 0) return "not_enabled";
    await writeBackupCodes(client, userId, hashes);
    return "replaced";
  });
}

/** Records the step of an accepted code. False when that step (or a later one) was already used. */
export async function recordUsedStep(client: QueryClient, userId: string, step: number): Promise<boolean> {
  const { rows } = await client.query(
    `UPDATE user_two_step SET last_used_step = $2, updated_at = now()
      WHERE user_id = $1 AND confirmed_at IS NOT NULL AND (last_used_step IS NULL OR last_used_step < $2)
      RETURNING user_id`,
    [userId, step],
  );
  return rows.length > 0;
}

/** Uses up one backup code. False when it does not exist or was already used. */
export async function useBackupCode(client: QueryClient, userId: string, codeHash: string): Promise<boolean> {
  const { rows } = await client.query(
    `UPDATE user_two_step_backup_codes SET used_at = now()
      WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
      RETURNING id`,
    [userId, codeHash],
  );
  return rows.length > 0;
}

export async function remainingBackupCodes(client: QueryClient, userId: string): Promise<number> {
  const { rows } = await client.query(
    `SELECT count(*)::int AS n FROM user_two_step_backup_codes WHERE user_id = $1 AND used_at IS NULL`,
    [userId],
  );
  return Number(rows[0]?.n ?? 0);
}

/** Turns two-step off: removes the secret, backup codes and open challenges together. */
export async function disableTwoStep(client: QueryClient, userId: string): Promise<void> {
  await inTransaction(client, async () => {
    await client.query(`DELETE FROM user_two_step_backup_codes WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM two_step_challenges WHERE user_id = $1`, [userId]);
    await client.query(`DELETE FROM user_two_step WHERE user_id = $1`, [userId]);
  });
}

export async function createChallenge(
  client: QueryClient,
  params: { userId: string; tokenHash: string; purpose: ChallengePurpose; expiresAt: Date },
): Promise<void> {
  await client.query(
    `INSERT INTO two_step_challenges (user_id, token_hash, purpose, expires_at) VALUES ($1, $2, $3, $4)`,
    [params.userId, params.tokenHash, params.purpose, params.expiresAt],
  );
}

export interface ChallengeAttempt {
  id: string;
  userId: string;
  purpose: ChallengePurpose;
}

/**
 * Counts one try against an open challenge. Null when it is unknown, used, expired or out of tries.
 * The count goes up before the code is checked, so a wrong code always costs a try.
 */
export async function takeChallengeAttempt(client: QueryClient, tokenHash: string): Promise<ChallengeAttempt | null> {
  const { rows } = await client.query(
    `UPDATE two_step_challenges SET attempts = attempts + 1
      WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() AND attempts < $2
      RETURNING id::text AS id, user_id AS "userId", purpose`,
    [tokenHash, CHALLENGE_MAX_ATTEMPTS],
  );
  const row = rows[0];
  if (!row) return null;
  return { id: String(row.id), userId: String(row.userId), purpose: row.purpose === "enrol" ? "enrol" : "verify" };
}

/** Marks a challenge used. False when another request already used it. */
export async function finishChallenge(client: QueryClient, challengeId: string): Promise<boolean> {
  const { rows } = await client.query(
    `UPDATE two_step_challenges SET used_at = now() WHERE id = $1::uuid AND used_at IS NULL RETURNING id`,
    [challengeId],
  );
  return rows.length > 0;
}
