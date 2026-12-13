/** Mounts Central (Logto) sign-in. Called from server/routes.ts.
 *
 * With CENTRAL_SSO_ENABLED unset, only GET /api/auth/central/status exists (it answers {enabled:false})
 * and native login is unchanged. With the flag on:
 * - GET  /auth/titan/desk/start and /api/auth/central/start: begin sign-in (Central's product path and the older alias).
 * - GET  /auth/titan/desk/callback and /api/auth/central/callback: the Logto redirect URI.
 * - POST /api/auth/central/link (signed in): connect the current Supercharged user to their Central identity.
 * - GET  /auth/titan/desk/logout: end the local session, then sign out at Logto.
 * Every sign-in runs Central's access check (#194) before a session is issued.
 * See docs/CENTRAL_LOGIN_AND_FRONT_DESK.md.
 */
import type { Express, Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db, pool } from "../../db";
import { storage } from "../../storage";
import { refreshTokens } from "@shared/schema";
import { loadCentralSsoConfig, type CentralSsoConfig } from "../../infrastructure/central-sso/config.ts";
import { createDiscoveryClient, createJwksClient, type Jwk, type OidcMetadata } from "../../infrastructure/central-sso/discovery.ts";
import { centralLogoutRedirect, createCentralOidcFlow } from "../../infrastructure/central-sso/oidc-flow.ts";
import { createDatabasePendingStore } from "../../infrastructure/central-sso/pending-store-db.ts";
import { createDeskCentralAccountResolver } from "../../infrastructure/central-sso/account-resolver.ts";
import { createDeskCentralLinkQuery } from "../../infrastructure/central-sso/link-query.ts";
import { createCentralAccessCheck } from "../../infrastructure/central-sso/access-check.ts";
import { createAccessApprovals, createCentralSignIn } from "../../infrastructure/central-sso/sign-in.ts";
import {
  createCentralSsoHandlers,
  CALLBACK_PATH,
  START_PATH,
  TITAN_START_PATH,
  TITAN_CALLBACK_PATH,
  TITAN_LOGOUT_PATH,
  LINK_START_PATH,
  STATUS_PATH,
  type SsoRequest,
  type SsoResponse,
} from "../../infrastructure/central-sso/http-handlers.ts";
import {
  authenticateToken,
  clearRefreshTokenCookie,
  createRefreshTokenData,
  generateShortAccessToken,
  getRefreshTokenFromCookie,
  hashRefreshToken,
  setRefreshTokenCookie,
  type AuthRequest,
} from "../../middleware/auth";
import { isCompanyId, withTenant } from "../../infrastructure/database/tenant-context.ts";
import { logger } from "../../utils/logger";

/** Where the browser lands. The login page finishes the session (refresh, then /api/auth/me). */
const LOGIN_PATH = "/login";
const SIGNED_IN_PATH = "/login?central=done";
const LINKED_PATH = "/app/settings?central_linked=1";

export function mountCentralSso(app: Express, config: CentralSsoConfig = loadCentralSsoConfig(process.env)): boolean {
  // Public and harmless: tells the login page whether to show the Central button.
  app.get(STATUS_PATH, (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ enabled: config.enabled === true });
  });
  if (config.enabled !== true) return false;

  const discovery = createDiscoveryClient({ issuer: config.issuer });
  const jwksByUri = new Map<string, (kid: string) => Promise<Jwk | null>>();
  const jwksKeys = async (kid: string): Promise<Jwk | null> => {
    const meta = await discovery();
    let getKey = jwksByUri.get(meta.jwksUri);
    if (!getKey) {
      getKey = createJwksClient({ jwksUri: meta.jwksUri });
      jwksByUri.set(meta.jwksUri, getKey);
    }
    return getKey(kid);
  };

  const flow = createCentralOidcFlow({
    config,
    discovery,
    jwksKeys,
    pending: createDatabasePendingStore({ db: pool }),
    // No company claim configured: the company comes from the user's single verified link (migration 0029).
    findLinkedCompanies: async (issuer: string, subject: string) => {
      const rows = await pool.query(
        "SELECT company_id::text AS company_id FROM app_central_desk_find_link_companies($1, $2)",
        [issuer, subject],
      );
      return rows.rows.map((r: { company_id: string }) => r.company_id).filter(isCompanyId);
    },
  });

  // Central's access check runs in signIn just before the resolver. The resolver only accepts a
  // selection that this process saw Central allow.
  const approvals = createAccessApprovals();
  const resolve = createDeskCentralAccountResolver({
    authoriseCentral: async (selection) => approvals.has(selection),
    queryLink: createDeskCentralLinkQuery(pool),
    resolveCompanyBinding: async (companyId: string) => {
      if (!isCompanyId(companyId)) return null;
      const rows = await withTenant(pool, companyId, (client) =>
        client.query("SELECT id FROM companies WHERE id = $1::uuid LIMIT 1", [companyId]),
      );
      return rows.rows.length === 1 ? companyId : null;
    },
  });

  const signIn = createCentralSignIn({
    complete: (input) => flow.complete(input),
    resolve,
    issueNativeToken: async (userId, role, companyId) => generateShortAccessToken(userId, role, companyId),
    checkAccess: createCentralAccessCheck({ apiBaseUrl: config.apiBaseUrl }),
    approvals,
    createLink: async ({ issuer, subject, companyId, userId }) => {
      const rows = await withTenant(pool, companyId, (client) =>
        client.query<{ ok: boolean }>("SELECT app_central_desk_create_link($1, $2, $3::uuid, $4) AS ok", [
          issuer,
          subject,
          companyId,
          userId,
        ]),
      );
      return rows.rows[0]?.ok === true;
    },
  });

  const handlers = createCentralSsoHandlers({
    flow,
    signIn,
    landingPath: SIGNED_IN_PATH,
    failurePath: LOGIN_PATH,
    linkedPath: LINKED_PATH,
    establishSession: async (account, req, res) => {
      // Local user record is the authority for active status and company scope.
      const user = await storage.getUser(account.userId);
      if (!user || user.isActive === false || user.companyId !== account.companyId) return false;
      const rt = createRefreshTokenData(
        user.id,
        typeof req.headers["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
        req.ip,
      );
      await db.insert(refreshTokens).values({
        userId: user.id,
        token: rt.hashedToken,
        expiresAt: rt.expiresAt,
        userAgent: rt.userAgent,
        ipAddress: rt.ipAddress,
        lastUsedAt: new Date(),
      });
      setRefreshTokenCookie(res as unknown as Response, rt.token);
      return true;
    },
  });

  const start = (req: Request, res: Response) => handlers.start(req as unknown as SsoRequest, res as unknown as SsoResponse);
  const callback = (req: Request, res: Response) => handlers.callback(req as unknown as SsoRequest, res as unknown as SsoResponse);
  app.get(START_PATH, start);
  app.get(TITAN_START_PATH, start);
  app.get(CALLBACK_PATH, callback);
  app.get(TITAN_CALLBACK_PATH, callback);

  // Link mode: the native session proves who the user is; the intent is stored server side only.
  app.post(LINK_START_PATH, authenticateToken, async (req: AuthRequest, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const userId = req.userId;
    const companyId = req.user?.companyId;
    if (typeof userId !== "string" || !isCompanyId(companyId)) {
      res.status(409).json({ error: "company_required" });
      return;
    }
    const user = await storage.getUser(userId).catch(() => undefined);
    if (!user || user.isActive === false || user.companyId !== companyId) {
      res.status(403).json({ error: "account_not_active" });
      return;
    }
    await handlers.startLink({ userId, companyId }, res as unknown as SsoResponse);
  });

  // Sign out here, then at Logto. The refresh token is revoked first, so a failed redirect still signs out locally.
  app.get(TITAN_LOGOUT_PATH, async (req: Request, res: Response) => {
    try {
      const refreshToken = getRefreshTokenFromCookie(req);
      if (refreshToken) {
        await db.update(refreshTokens).set({ isValid: false }).where(eq(refreshTokens.token, hashRefreshToken(refreshToken)));
      }
    } catch (error) {
      logger.error("Central sign-out: local session revoke failed", error, "Auth");
    }
    clearRefreshTokenCookie(res);
    let meta: OidcMetadata | null = null;
    try {
      meta = await discovery();
    } catch {
      meta = null;
    }
    res.redirect(302, centralLogoutRedirect(config, meta) ?? LOGIN_PATH);
  });

  logger.info("Central sign-in routes mounted", undefined, "Auth");
  return true;
}
