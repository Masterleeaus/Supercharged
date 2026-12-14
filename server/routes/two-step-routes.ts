// Two-step login routes (#471 phase 4). Rules: ./two-step.ts. Storage: ./two-step-store.ts.
// Tables: migrations/0042_user_two_step.sql.
//
// After a correct password (POST /api/auth/login), beginTwoStepIfNeeded decides whether a session is
// issued straight away or the response carries a challenge token instead:
// - POST /api/auth/two-step/verify         challenge + 6-digit code or a backup code -> session.
// - POST /api/auth/two-step/enrol/start    challenge (platform admin without two-step) -> secret and link.
// - POST /api/auth/two-step/enrol/finish   challenge + first code -> backup codes and session.
// Signed-in account settings:
// - GET  /api/auth/two-step                status: on or off, required or not, backup codes left.
// - POST /api/auth/two-step/setup          start: a new secret and otpauth link.
// - POST /api/auth/two-step/enable         first code -> on, returns backup codes.
// - POST /api/auth/two-step/backup-codes   current code -> new backup codes (old ones stop working).
// - POST /api/auth/two-step/disable        password + current code -> off. Refused for platform admins.

import { Router, Request, Response } from "express";
import bcrypt from "bcrypt";
import type { User } from "@shared/schema";
import { logger } from "../utils/logger";
import { logAuditEvent } from "../services/audit-log";
import { decryptCredentialValue, encryptCredentialValue, loadCredentialKey } from "../utils/credential-crypto";
import { RouteContext, AuthRequest } from "./common";
import { issueLoginSession } from "./auth-session";
import type { QueryClient } from "./company-membership-store";
import {
  challengeExpiry,
  disableRefusal,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCode,
  hashChallengeToken,
  issueChallengeToken,
  looksLikeChallengeToken,
  normaliseBackupCode,
  normaliseTotpCode,
  otpauthUri,
  twoStepRequirement,
  verifyTotp,
  CHALLENGE_TTL_SECONDS,
} from "./two-step";
import {
  confirmSetup,
  createChallenge,
  disableTwoStep,
  finishChallenge,
  getTwoStep,
  recordUsedStep,
  remainingBackupCodes,
  replaceBackupCodes,
  startSetup,
  takeChallengeAttempt,
  useBackupCode,
  type TwoStepRecord,
} from "./two-step-store";

const NOT_CONFIGURED = { error: "Two-step login is not set up on this server", code: "TWO_STEP_NOT_CONFIGURED" };
const BAD_CODE = { error: "That code didn't work. Check your authenticator app and try again.", code: "TWO_STEP_BAD_CODE" };
const BAD_CHALLENGE = { error: "This sign-in has expired. Please sign in again.", code: "TWO_STEP_CHALLENGE_INVALID" };

export function twoStepConfigured(): boolean {
  try {
    loadCredentialKey();
    return true;
  } catch {
    return false;
  }
}

type Db = RouteContext["db"];

// Auth tables are per user, not per company, so these queries run on a plain pool client from the
// app's db handle (the same access the rest of the sign-in code has), not inside withTenant().
async function withClient<T>(db: Db, work: (client: QueryClient) => Promise<T>): Promise<T> {
  const client = await db.$client.connect();
  try {
    return await work(client as unknown as QueryClient);
  } finally {
    client.release();
  }
}

export interface TwoStepChallengeBody {
  twoStepRequired: true;
  mode: "verify" | "enrol";
  challengeToken: string;
  expiresIn: number;
}

/** Called by password login after the password and account checks pass. Null means: issue a session now. */
export async function beginTwoStepIfNeeded(db: Db, user: User): Promise<TwoStepChallengeBody | null> {
  const configured = twoStepConfigured();
  return withClient(db, async (client) => {
    const record = await getTwoStep(client, user.id);
    const mode = twoStepRequirement({ platformRole: user.role, enabled: record?.enabled === true, configured });
    if (mode === "none") {
      if (user.role === "admin" && !configured) {
        logger.warn(`Platform admin ${user.id} signed in without two-step: CREDENTIAL_ENCRYPTION_KEY is not set`, undefined, "Auth");
      }
      return null;
    }
    const { token, hash } = issueChallengeToken();
    await createChallenge(client, { userId: user.id, tokenHash: hash, purpose: mode, expiresAt: challengeExpiry(new Date()) });
    return { twoStepRequired: true, mode, challengeToken: token, expiresIn: CHALLENGE_TTL_SECONDS };
  });
}

/** Checks a 6-digit code or a backup code for an account with two-step on, and uses it up. */
async function checkSecondFactor(client: QueryClient, userId: string, record: TwoStepRecord, code: unknown): Promise<"totp" | "backup" | null> {
  const totp = normaliseTotpCode(code);
  if (totp) {
    const step = verifyTotp({ secret: decryptCredentialValue(record.secretEncrypted), code: totp, now: new Date(), lastUsedStep: record.lastUsedStep });
    if (step === null) return null;
    return (await recordUsedStep(client, userId, step)) ? "totp" : null;
  }
  const backup = normaliseBackupCode(code);
  if (backup) return (await useBackupCode(client, userId, hashBackupCode(backup))) ? "backup" : null;
  return null;
}

export function registerTwoStepRoutes(router: Router, ctx: RouteContext): void {
  const { db, storage, authenticateToken, strictRateLimiter } = ctx;

  async function finishSignIn(req: Request, res: Response, user: User, challengeId: string, extra: Record<string, unknown> = {}) {
    if (!(await withClient(db, (client) => finishChallenge(client, challengeId)))) {
      return res.status(401).json(BAD_CHALLENGE);
    }
    if (user.isActive === false) {
      return res.status(403).json({ error: "Your account has been suspended. Please contact support for assistance.", code: "ACCOUNT_SUSPENDED" });
    }
    const session = await issueLoginSession(db, req, res, user);
    return res.json({ ...session, ...extra });
  }

  router.post("/api/auth/two-step/verify", strictRateLimiter, async (req: Request, res: Response) => {
    try {
      const token = req.body?.challengeToken;
      if (!looksLikeChallengeToken(token)) return res.status(401).json(BAD_CHALLENGE);
      const outcome = await withClient(db, async (client) => {
        const attempt = await takeChallengeAttempt(client, hashChallengeToken(token));
        if (!attempt || attempt.purpose !== "verify") return { kind: "challenge" as const };
        const record = await getTwoStep(client, attempt.userId);
        if (!record?.enabled) return { kind: "challenge" as const };
        const used = await checkSecondFactor(client, attempt.userId, record, req.body?.code);
        if (!used) return { kind: "code" as const };
        const backupLeft = used === "backup" ? await remainingBackupCodes(client, attempt.userId) : undefined;
        return { kind: "ok" as const, attempt, used, backupLeft };
      });
      if (outcome.kind === "challenge") return res.status(401).json(BAD_CHALLENGE);
      if (outcome.kind === "code") return res.status(401).json(BAD_CODE);
      const user = await storage.getUser(outcome.attempt.userId);
      if (!user) return res.status(401).json(BAD_CHALLENGE);
      if (outcome.used === "backup") {
        void logAuditEvent({ action: "user.two_step_backup_code_used", userId: user.id, ipAddress: req.ip, metadata: { backupCodesLeft: outcome.backupLeft } });
      }
      return finishSignIn(req, res, user, outcome.attempt.id, outcome.backupLeft === undefined ? {} : { backupCodesLeft: outcome.backupLeft });
    } catch (error) {
      logger.error("Two-step verify error", error, "Auth");
      res.status(500).json({ error: "Could not check the code" });
    }
  });

  router.post("/api/auth/two-step/enrol/start", strictRateLimiter, async (req: Request, res: Response) => {
    try {
      if (!twoStepConfigured()) return res.status(503).json(NOT_CONFIGURED);
      const token = req.body?.challengeToken;
      if (!looksLikeChallengeToken(token)) return res.status(401).json(BAD_CHALLENGE);
      const result = await withClient(db, async (client) => {
        const attempt = await takeChallengeAttempt(client, hashChallengeToken(token));
        if (!attempt || attempt.purpose !== "enrol") return null;
        const user = await storage.getUser(attempt.userId);
        if (!user) return null;
        const secret = generateTotpSecret();
        if ((await startSetup(client, user.id, encryptCredentialValue(secret))) !== "started") return null;
        return { secret, otpauthUrl: otpauthUri(user.email, secret) };
      });
      if (!result) return res.status(401).json(BAD_CHALLENGE);
      res.json(result);
    } catch (error) {
      logger.error("Two-step enrol start error", error, "Auth");
      res.status(500).json({ error: "Could not start two-step setup" });
    }
  });

  router.post("/api/auth/two-step/enrol/finish", strictRateLimiter, async (req: Request, res: Response) => {
    try {
      if (!twoStepConfigured()) return res.status(503).json(NOT_CONFIGURED);
      const token = req.body?.challengeToken;
      if (!looksLikeChallengeToken(token)) return res.status(401).json(BAD_CHALLENGE);
      const outcome = await withClient(db, async (client) => {
        const attempt = await takeChallengeAttempt(client, hashChallengeToken(token));
        if (!attempt || attempt.purpose !== "enrol") return { kind: "challenge" as const };
        const record = await getTwoStep(client, attempt.userId);
        if (!record || record.enabled) return { kind: "challenge" as const };
        const step = verifyTotp({ secret: decryptCredentialValue(record.secretEncrypted), code: req.body?.code, now: new Date() });
        if (step === null) return { kind: "code" as const };
        const backup = generateBackupCodes();
        if ((await confirmSetup(client, attempt.userId, step, backup.hashes)) !== "enabled") return { kind: "challenge" as const };
        return { kind: "ok" as const, attempt, backupCodes: backup.codes };
      });
      if (outcome.kind === "challenge") return res.status(401).json(BAD_CHALLENGE);
      if (outcome.kind === "code") return res.status(401).json(BAD_CODE);
      const user = await storage.getUser(outcome.attempt.userId);
      if (!user) return res.status(401).json(BAD_CHALLENGE);
      void logAuditEvent({ action: "user.two_step_on", userId: user.id, ipAddress: req.ip, metadata: { at: "sign_in" } });
      logger.info(`User ${user.id} turned on two-step login at sign-in`, undefined, "Auth");
      return finishSignIn(req, res, user, outcome.attempt.id, { backupCodes: outcome.backupCodes });
    } catch (error) {
      logger.error("Two-step enrol finish error", error, "Auth");
      res.status(500).json({ error: "Could not finish two-step setup" });
    }
  });

  router.get("/api/auth/two-step", authenticateToken, async (req: AuthRequest, res: Response) => {
    try {
      const status = await withClient(db, async (client) => {
        const record = await getTwoStep(client, req.userId!);
        const enabled = record?.enabled === true;
        return {
          enabled,
          required: req.userRole === "admin",
          available: twoStepConfigured(),
          backupCodesLeft: enabled ? await remainingBackupCodes(client, req.userId!) : 0,
        };
      });
      res.json(status);
    } catch (error) {
      logger.error("Two-step status error", error, "Auth");
      res.status(500).json({ error: "Could not read two-step status" });
    }
  });

  router.post("/api/auth/two-step/setup", authenticateToken, strictRateLimiter, async (req: AuthRequest, res: Response) => {
    try {
      if (!twoStepConfigured()) return res.status(503).json(NOT_CONFIGURED);
      const user = await storage.getUser(req.userId!);
      if (!user) return res.status(401).json({ error: "User not found" });
      const secret = generateTotpSecret();
      const started = await withClient(db, (client) => startSetup(client, user.id, encryptCredentialValue(secret)));
      if (started === "already_enabled") {
        return res.status(409).json({ error: "Two-step login is already on", code: "TWO_STEP_ALREADY_ON" });
      }
      res.json({ secret, otpauthUrl: otpauthUri(user.email, secret) });
    } catch (error) {
      logger.error("Two-step setup error", error, "Auth");
      res.status(500).json({ error: "Could not start two-step setup" });
    }
  });

  router.post("/api/auth/two-step/enable", authenticateToken, strictRateLimiter, async (req: AuthRequest, res: Response) => {
    try {
      if (!twoStepConfigured()) return res.status(503).json(NOT_CONFIGURED);
      const outcome = await withClient(db, async (client) => {
        const record = await getTwoStep(client, req.userId!);
        if (!record || record.enabled) return { kind: "not_pending" as const };
        const step = verifyTotp({ secret: decryptCredentialValue(record.secretEncrypted), code: req.body?.code, now: new Date() });
        if (step === null) return { kind: "code" as const };
        const backup = generateBackupCodes();
        if ((await confirmSetup(client, req.userId!, step, backup.hashes)) !== "enabled") return { kind: "not_pending" as const };
        return { kind: "ok" as const, backupCodes: backup.codes };
      });
      if (outcome.kind === "not_pending") {
        return res.status(409).json({ error: "Start two-step setup first", code: "TWO_STEP_NOT_PENDING" });
      }
      if (outcome.kind === "code") return res.status(400).json(BAD_CODE);
      void logAuditEvent({ action: "user.two_step_on", userId: req.userId, ipAddress: req.ip, metadata: { at: "settings" } });
      logger.info(`User ${req.userId} turned on two-step login`, undefined, "Auth");
      res.json({ success: true, backupCodes: outcome.backupCodes });
    } catch (error) {
      logger.error("Two-step enable error", error, "Auth");
      res.status(500).json({ error: "Could not turn on two-step login" });
    }
  });

  router.post("/api/auth/two-step/backup-codes", authenticateToken, strictRateLimiter, async (req: AuthRequest, res: Response) => {
    try {
      const outcome = await withClient(db, async (client) => {
        const record = await getTwoStep(client, req.userId!);
        if (!record?.enabled) return { kind: "off" as const };
        if (!(await checkSecondFactor(client, req.userId!, record, req.body?.code))) return { kind: "code" as const };
        const backup = generateBackupCodes();
        if ((await replaceBackupCodes(client, req.userId!, backup.hashes)) !== "replaced") return { kind: "off" as const };
        return { kind: "ok" as const, backupCodes: backup.codes };
      });
      if (outcome.kind === "off") return res.status(409).json({ error: "Two-step login is off", code: "TWO_STEP_OFF" });
      if (outcome.kind === "code") return res.status(400).json(BAD_CODE);
      res.json({ success: true, backupCodes: outcome.backupCodes });
    } catch (error) {
      logger.error("Two-step backup codes error", error, "Auth");
      res.status(500).json({ error: "Could not make new backup codes" });
    }
  });

  router.post("/api/auth/two-step/disable", authenticateToken, strictRateLimiter, async (req: AuthRequest, res: Response) => {
    try {
      const refusal = disableRefusal(req.userRole);
      if (refusal) return res.status(403).json({ error: refusal, code: "TWO_STEP_REQUIRED" });
      const user = await storage.getUser(req.userId!);
      if (!user) return res.status(401).json({ error: "User not found" });
      const password = req.body?.password;
      if (typeof password !== "string" || !(await bcrypt.compare(password, user.password))) {
        return res.status(400).json({ error: "Your password is not right", code: "TWO_STEP_BAD_PASSWORD" });
      }
      const outcome = await withClient(db, async (client) => {
        const record = await getTwoStep(client, user.id);
        if (!record) return "off" as const;
        if (record.enabled && !(await checkSecondFactor(client, user.id, record, req.body?.code))) return "code" as const;
        await disableTwoStep(client, user.id);
        return "done" as const;
      });
      if (outcome === "code") return res.status(400).json(BAD_CODE);
      if (outcome === "done") {
        void logAuditEvent({ action: "user.two_step_off", userId: user.id, ipAddress: req.ip });
        logger.info(`User ${user.id} turned off two-step login`, undefined, "Auth");
      }
      res.json({ success: true });
    } catch (error) {
      logger.error("Two-step disable error", error, "Auth");
      res.status(500).json({ error: "Could not turn off two-step login" });
    }
  });
}
