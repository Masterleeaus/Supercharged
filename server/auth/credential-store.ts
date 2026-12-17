// One place for every login secret (#471 phase 5).
//
// Password hashes, emailed codes (sign-up and password reset) and refresh tokens are read and written
// only through this module. The auth routes no longer touch those columns directly.
//
// Today the store runs in "legacy" layout: it uses the tables the secrets already live in
// (users.password, otp_verifications, refresh_tokens). The table and column names are kept in
// LEGACY_LAYOUT below, so moving the secrets into the separate `auth` schema is a change to this file
// and to the connection it is given, not to every route. See docs/working/AUTH_SCHEMA_HANDOFF.md.
//
// The store runs on whatever client it is given. server/db.ts gives it `authPool`, which is a separate
// connection when AUTH_DATABASE_URL is set and the main pool otherwise.
//
// Times: the columns are `timestamp without time zone` holding UTC, the way drizzle writes them.
// Every time goes in as an ISO string read as UTC, and comes out as UTC, so the session time zone
// of the connection never changes a value.

// Row types are type aliases, not interfaces, so they fit pg's open row constraint (a string-keyed record).
export interface QueryResultLike<Row> {
  rows: Row[];
  rowCount: number | null;
}

/** The part of pg's Pool or Client this module uses. */
export interface QueryClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResultLike<Row>>;
}

export interface OtpRecord {
  id: string;
  email: string;
  otpCode: string;
  expiresAt: Date;
  attempts: number;
  verified: boolean;
  createdAt: Date;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  token: string;
  expiresAt: Date;
  isValid: boolean;
  lastUsedAt: Date | null;
  createdAt: Date;
  companyId: string | null;
}

export interface NewRefreshToken {
  userId: string;
  /** The sha256 hash of the token, never the token itself. */
  token: string;
  expiresAt: Date;
  userAgent?: string;
  ipAddress?: string;
  lastUsedAt?: Date;
  companyId?: string | null;
}

export interface CredentialStore {
  readonly layout: "legacy";

  getPasswordHash(userId: string): Promise<string | null>;
  setPasswordHash(userId: string, hash: string): Promise<void>;
  /**
   * Call after a user row is created with a password hash. In the legacy layout the hash is already
   * in users.password, so this does nothing; in the auth layout it writes the hash to the auth schema.
   */
  afterUserCreated(userId: string, hash: string): Promise<void>;

  countOtpsSince(email: string, since: Date): Promise<number>;
  createOtp(input: { email: string; otpCode: string; expiresAt: Date }): Promise<void>;
  latestOtp(email: string, verified: boolean): Promise<OtpRecord | null>;
  /** Counts one failed attempt on a still-live unverified code. */
  recordOtpFailure(id: string, expectedHash: string): Promise<number | null>;
  /** Claims the current code once, optionally replacing its hash with the reset proof. */
  markOtpVerified(id: string, expectedHash: string, replacementHash?: string): Promise<boolean>;
  /** Consumes the reset proof, changes the password and revokes existing refresh rows atomically. */
  resetPasswordWithProof(input: { otpId: string; email: string; userId: string; proofHash: string; passwordHash: string }): Promise<boolean>;
  consumeSignupProof(id: string, email: string, proofHash: string): Promise<boolean>;
  deleteOtpsForEmail(email: string): Promise<void>;

  createRefreshToken(input: NewRefreshToken): Promise<void>;
  findValidRefreshToken(tokenHash: string): Promise<RefreshTokenRecord | null>;
  /** The token with this hash, valid or already replaced (#471 phase 6 reuse detection). */
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  /**
   * Replaces a valid token with a new one in one statement: the old row is marked not valid with
   * last_used_at = at, and the new row is inserted. Returns false when the old row was no longer valid
   * (another request replaced it first), in which case nothing is inserted.
   */
  rotateRefreshToken(oldId: string, next: NewRefreshToken, at?: Date): Promise<boolean>;
  touchRefreshToken(id: string, at?: Date): Promise<void>;
  setRefreshTokenCompany(id: string, companyId: string | null): Promise<void>;
  // The "invalidate" methods below delete the row (#471 phase 6). Only rotation leaves a row marked not
  // valid, so such a row always means "already replaced".
  invalidateRefreshToken(id: string): Promise<void>;
  /** Ends the token with this hash. With a user id, only when it belongs to that user. */
  invalidateRefreshTokenByHash(tokenHash: string, userId?: string): Promise<void>;
  invalidateAllRefreshTokensForUser(userId: string): Promise<void>;
  /** Ends every token of the user except the one with this hash (the device making the request). */
  invalidateOtherRefreshTokensForUser(userId: string, keepTokenHash: string): Promise<void>;
  deleteExpiredRefreshTokens(now?: Date): Promise<number>;
}

/** Where each secret lives today. Identifiers here are fixed strings, never input. */
export const LEGACY_LAYOUT = {
  passwords: { table: "users", userId: "id", hash: "password" },
  otps: { table: "otp_verifications" },
  refreshTokens: { table: "refresh_tokens" },
} as const;

const utcIn = (d: Date) => d.toISOString();

type OtpRow = {
  id: string;
  email: string;
  otp_code: string;
  expires_at: Date | string;
  attempts: number;
  verified: boolean;
  created_at: Date | string;
};

type RefreshRow = {
  id: string;
  user_id: string;
  token: string;
  expires_at: Date | string;
  is_valid: boolean;
  last_used_at: Date | string | null;
  created_at: Date | string;
  company_id: string | null;
};

const toDate = (v: Date | string) => (v instanceof Date ? v : new Date(v));

function otpFromRow(r: OtpRow): OtpRecord {
  return {
    id: r.id,
    email: r.email,
    otpCode: r.otp_code,
    expiresAt: toDate(r.expires_at),
    attempts: Number(r.attempts),
    verified: r.verified,
    createdAt: toDate(r.created_at),
  };
}

function refreshFromRow(r: RefreshRow): RefreshTokenRecord {
  return {
    id: r.id,
    userId: r.user_id,
    token: r.token,
    expiresAt: toDate(r.expires_at),
    isValid: r.is_valid,
    lastUsedAt: r.last_used_at == null ? null : toDate(r.last_used_at),
    createdAt: toDate(r.created_at),
    companyId: r.company_id ?? null,
  };
}

// A timestamp column read back as a UTC instant.
const utcOut = (col: string) => `(${col} AT TIME ZONE 'UTC') AS ${col}`;
// A parameter written into a timestamp column as UTC.
const utcParam = (n: number) => `($${n}::timestamptz AT TIME ZONE 'UTC')`;
// The column default now() would store the session's local time; write UTC instead.
const UTC_NOW = `(now() AT TIME ZONE 'UTC')`;

export function createCredentialStore(client: QueryClient): CredentialStore {
  const P = LEGACY_LAYOUT.passwords;
  const OTP = LEGACY_LAYOUT.otps.table;
  const RT = LEGACY_LAYOUT.refreshTokens.table;

  const otpCols = `id, email, otp_code, ${utcOut("expires_at")}, attempts, verified, ${utcOut("created_at")}`;
  const rtCols = `id, user_id, token, ${utcOut("expires_at")}, is_valid, ${utcOut("last_used_at")}, ${utcOut("created_at")}, company_id`;

  return {
    layout: "legacy",

    async getPasswordHash(userId) {
      const r = await client.query<{ hash: string | null }>(
        `SELECT ${P.hash} AS hash FROM ${P.table} WHERE ${P.userId} = $1 LIMIT 1`,
        [userId],
      );
      return r.rows[0]?.hash ?? null;
    },

    async setPasswordHash(userId, hash) {
      await client.query(
        `UPDATE ${P.table} SET ${P.hash} = $2, updated_at = ${utcParam(3)} WHERE ${P.userId} = $1`,
        [userId, hash, utcIn(new Date())],
      );
    },

    async afterUserCreated() {
      // Legacy layout: the hash was written with the user row.
    },

    async countOtpsSince(email, since) {
      const r = await client.query<{ n: string | number }>(
        `SELECT count(*) AS n FROM ${OTP} WHERE email = $1 AND created_at >= ${utcParam(2)}`,
        [email, utcIn(since)],
      );
      return Number(r.rows[0]?.n ?? 0);
    },

    async createOtp({ email, otpCode, expiresAt }) {
      await client.query(
        `INSERT INTO ${OTP} (email, otp_code, expires_at, created_at) VALUES ($1, $2, ${utcParam(3)}, ${UTC_NOW})`,
        [email, otpCode, utcIn(expiresAt)],
      );
    },

    async latestOtp(email, verified) {
      const r = await client.query<OtpRow>(
        `SELECT ${otpCols} FROM ${OTP} WHERE email = $1 AND verified = $2 ORDER BY ${OTP}.created_at DESC LIMIT 1`,
        [email, verified],
      );
      return r.rows[0] ? otpFromRow(r.rows[0]) : null;
    },

    async recordOtpFailure(id, expectedHash) {
      const r = await client.query<{ attempts: number }>(
        `UPDATE ${OTP} SET attempts = attempts + 1
         WHERE id = $1 AND otp_code = $2 AND verified = false AND attempts < 3
           AND expires_at > ${UTC_NOW} RETURNING attempts`, [id, expectedHash],
      );
      return r.rows.length === 1 ? Number(r.rows[0].attempts) : null;
    },

    async markOtpVerified(id, expectedHash, replacementHash) {
      const r = await client.query(
        `UPDATE ${OTP} SET verified = true, otp_code = COALESCE($3::text, otp_code)
         WHERE id = $1 AND otp_code = $2 AND verified = false AND attempts < 3
           AND expires_at > ${UTC_NOW} RETURNING id`, [id, expectedHash, replacementHash ?? null],
      );
      return r.rowCount === 1;
    },

    async resetPasswordWithProof({ otpId, email, userId, proofHash, passwordHash }) {
      // Claim the exact proof and account in one statement. Any failed write
      // rolls back proof consumption, password update and refresh revocation.
      const r = await client.query(
        `WITH target AS (
           SELECT ${P.userId} FROM ${P.table} WHERE ${P.userId} = $3 AND email = $2 FOR UPDATE
         ), consumed AS (
           DELETE FROM ${OTP} o USING target
           WHERE o.id = $1 AND o.email = $2 AND o.otp_code = $4 AND o.verified = true
             AND o.created_at BETWEEN ${UTC_NOW} - interval '10 minutes' AND ${UTC_NOW}
           RETURNING o.id
         ), changed AS (
           UPDATE ${P.table} u SET ${P.hash} = $5, updated_at = ${UTC_NOW}
           FROM target WHERE u.${P.userId} = target.${P.userId} AND EXISTS (SELECT 1 FROM consumed)
           RETURNING u.${P.userId} AS id
         ), revoked AS (
           DELETE FROM ${RT} WHERE user_id IN (SELECT id FROM changed) RETURNING id
         ), discarded AS (
           DELETE FROM ${OTP} WHERE email = $2 AND id <> $1
             AND EXISTS (SELECT 1 FROM changed) RETURNING id
         ) SELECT id FROM changed`,
        [otpId, email, userId, proofHash, passwordHash],
      );
      return r.rowCount === 1;
    },

    async consumeSignupProof(id, email, proofHash) {
      // A password-reset hash or historical verified OTP is never a signup proof.
      if (!/^signup1\$[0-9a-f]{64}$/.test(proofHash)) return false;
      const r = await client.query(
        `DELETE FROM ${OTP} WHERE id = $1 AND email = $2 AND otp_code = $3
         AND verified = true AND expires_at > ${UTC_NOW} RETURNING id`, [id, email, proofHash],
      );
      return r.rowCount === 1;
    },

    async deleteOtpsForEmail(email) {
      await client.query(`DELETE FROM ${OTP} WHERE email = $1`, [email]);
    },

    async createRefreshToken(t) {
      await client.query(
        `INSERT INTO ${RT} (user_id, token, expires_at, user_agent, ip_address, last_used_at, company_id, created_at)
         VALUES ($1, $2, ${utcParam(3)}, $4, $5, ${utcParam(6)}, $7, ${UTC_NOW})`,
        [
          t.userId,
          t.token,
          utcIn(t.expiresAt),
          t.userAgent ?? null,
          t.ipAddress ?? null,
          t.lastUsedAt ? utcIn(t.lastUsedAt) : null,
          t.companyId ?? null,
        ],
      );
    },

    async findValidRefreshToken(tokenHash) {
      const r = await client.query<RefreshRow>(
        `SELECT ${rtCols} FROM ${RT} WHERE token = $1 AND is_valid = true LIMIT 1`,
        [tokenHash],
      );
      return r.rows[0] ? refreshFromRow(r.rows[0]) : null;
    },

    async findRefreshTokenByHash(tokenHash) {
      const r = await client.query<RefreshRow>(`SELECT ${rtCols} FROM ${RT} WHERE token = $1 LIMIT 1`, [tokenHash]);
      return r.rows[0] ? refreshFromRow(r.rows[0]) : null;
    },

    async rotateRefreshToken(oldId, t, at = new Date()) {
      const r = await client.query(
        `WITH replaced AS (
           UPDATE ${RT} SET is_valid = false, last_used_at = ${utcParam(2)}
           WHERE id = $1 AND is_valid = true
           RETURNING id
         )
         INSERT INTO ${RT} (user_id, token, expires_at, user_agent, ip_address, last_used_at, company_id, created_at)
         SELECT $3, $4, ${utcParam(5)}, $6, $7, ${utcParam(2)}, $8, ${UTC_NOW} FROM replaced`,
        [
          oldId,
          utcIn(at),
          t.userId,
          t.token,
          utcIn(t.expiresAt),
          t.userAgent ?? null,
          t.ipAddress ?? null,
          t.companyId ?? null,
        ],
      );
      return (r.rowCount ?? 0) === 1;
    },

    async touchRefreshToken(id, at = new Date()) {
      await client.query(`UPDATE ${RT} SET last_used_at = ${utcParam(2)} WHERE id = $1`, [id, utcIn(at)]);
    },

    async setRefreshTokenCompany(id, companyId) {
      await client.query(`UPDATE ${RT} SET company_id = $2 WHERE id = $1`, [id, companyId]);
    },

    async invalidateRefreshToken(id) {
      await client.query(`DELETE FROM ${RT} WHERE id = $1`, [id]);
    },

    async invalidateRefreshTokenByHash(tokenHash, userId) {
      if (userId === undefined) {
        await client.query(`DELETE FROM ${RT} WHERE token = $1`, [tokenHash]);
      } else {
        await client.query(`DELETE FROM ${RT} WHERE token = $1 AND user_id = $2`, [tokenHash, userId]);
      }
    },

    async invalidateAllRefreshTokensForUser(userId) {
      await client.query(`DELETE FROM ${RT} WHERE user_id = $1`, [userId]);
    },

    async invalidateOtherRefreshTokensForUser(userId, keepTokenHash) {
      await client.query(`DELETE FROM ${RT} WHERE user_id = $1 AND token <> $2`, [userId, keepTokenHash]);
    },

    async deleteExpiredRefreshTokens(now = new Date()) {
      const r = await client.query(`DELETE FROM ${RT} WHERE expires_at < ${utcParam(1)}`, [utcIn(now)]);
      return r.rowCount ?? 0;
    },
  };
}
