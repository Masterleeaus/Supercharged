/**
 * Connector admin API (#351, #353). Every route runs: authenticate, admin role, company scope, rate limiter.
 * The company comes only from the verified session (res.locals.companyId). Bodies, queries and params never
 * choose the company.
 *
 *   GET    /api/connectors                      health of every registered connector for the company
 *   POST   /api/connectors/:id/api-key          save an API key (sealed in the vault) and enable the connector
 *   POST   /api/connectors/:id/oauth/start      start an OAuth connect; returns the vendor sign-in URL
 *   POST   /api/connectors/oauth/complete       finish an OAuth connect with { state, code } from the callback page
 *   POST   /api/connectors/:id/test             run the connector's first read action
 *   POST   /api/connectors/:id/pause | resume   stop or restart syncing without disconnecting
 *   DELETE /api/connectors/:id                  revoke where supported, remove credentials and disable
 *
 * Responses never carry credentials, tokens or sealed values. Errors are fixed phrases with a plain-language
 * fix from the failure guide. A vendor refusal is answered with 422, never 401, so the app does not read it as
 * the user's own session ending.
 */
import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import { apiRateLimiter } from '../../middleware/rateLimiter.ts';
import { ConnectorError } from '../sdk/contract.ts';
import type { ConnectorRegistry, SettingsStore } from '../registry.ts';
import type { CredentialStore, CredentialVault } from '../vault/credential-vault.ts';
import type { createOAuthFlow } from '../vault/oauth-flow.ts';
import type { createConnectorAdmin } from './actions.ts';
import { loadCompanyHealth } from './company-health.ts';
import { guideFor } from './failure-guide.ts';
import type { ConnectorStateStore } from './state.ts';

export const CONNECTORS_PATH = '/api/connectors';

const CONNECTOR_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_API_KEY = 4096;
const MAX_CONFIG_KEYS = 32;

export interface ConnectorRouteDeps {
  registry: ConnectorRegistry;
  settings: SettingsStore;
  state: ConnectorStateStore;
  credentials: CredentialStore;
  vault: CredentialVault;
  admin: ReturnType<typeof createConnectorAdmin>;
  /** Null when no connector has OAuth app credentials configured. */
  oauth: ReturnType<typeof createOAuthFlow> | null;
  /** Connector ids that have OAuth app credentials configured. */
  oauthConfigured: ReadonlySet<string>;
  now?: () => Date;
}

export interface ConnectorRouteGuards {
  authenticate: RequestHandler;
  requireAdmin: RequestHandler;
  requireCompanyScope: RequestHandler;
}

const STATUS_FOR: Record<string, number> = {
  validation: 400,
  not_found: 404,
  forbidden: 403,
  conflict: 409,
  auth: 422,
  rate_limited: 429,
  timeout: 504,
  upstream: 502,
  unknown: 502,
};

function companyOf(res: Response): string {
  const companyId = res.locals?.companyId;
  if (typeof companyId !== 'string' || companyId.length === 0) throw new ConnectorError('forbidden', 'company scope required');
  return companyId;
}

function connectorIdOf(req: Request): string {
  const id = req.params.id;
  if (typeof id !== 'string' || !CONNECTOR_ID.test(id)) throw new ConnectorError('validation', 'connector id is not valid');
  return id;
}

function plainConfig(value: unknown): Record<string, string | number | boolean> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new ConnectorError('validation', 'config must be an object');
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > MAX_CONFIG_KEYS) throw new ConnectorError('validation', 'config has too many fields');
  const out: Record<string, string | number | boolean> = {};
  for (const [key, v] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key)) throw new ConnectorError('validation', 'config field name is not valid');
    if (typeof v === 'string' ? v.length > 1024 : typeof v !== 'number' && typeof v !== 'boolean') {
      throw new ConnectorError('validation', 'config values must be short text, numbers or true/false');
    }
    out[key] = v as string | number | boolean;
  }
  return out;
}

function sendError(res: Response, error: unknown): void {
  const code = error instanceof ConnectorError ? error.code : 'unknown';
  const guide = guideFor(code);
  res.status(STATUS_FOR[code] ?? 502).json({ error: code, message: guide.message, fix: guide.fix });
}

export function createConnectorAdminRouter(deps: ConnectorRouteDeps, guards: ConnectorRouteGuards): Router {
  const router = Router();
  const chain: RequestHandler[] = [guards.authenticate, guards.requireAdmin, guards.requireCompanyScope, apiRateLimiter];
  const now = deps.now ?? (() => new Date());

  const handle =
    (work: (req: Request, res: Response) => Promise<unknown>) =>
    async (req: Request, res: Response, _next: NextFunction) => {
      try {
        const body = await work(req, res);
        if (!res.headersSent) res.json(body);
      } catch (error) {
        sendError(res, error);
      }
    };

  const isConnected = async (companyId: string, connectorId: string): Promise<boolean> => {
    if (deps.registry.get(connectorId)?.definition.auth === 'none') return (await deps.settings.get(companyId, connectorId))?.enabled === true;
    return (await deps.credentials.get(companyId, connectorId)) !== null;
  };

  const tokenExpiresAt = async (companyId: string, connectorId: string): Promise<string | null> => {
    if (deps.registry.get(connectorId)?.definition.auth !== 'oauth2') return null;
    try {
      const creds = await deps.vault.load(companyId, connectorId);
      return creds?.type === 'oauth2' && creds.expiresAt !== undefined ? new Date(creds.expiresAt).toISOString() : null;
    } catch {
      // A credential that no longer opens (for example after a key change) reads as no expiry; test shows the fault.
      return null;
    }
  };

  router.get(
    CONNECTORS_PATH,
    ...chain,
    handle(async (_req, res) => {
      const companyId = companyOf(res);
      const health = await loadCompanyHealth(
        { registry: deps.registry, settings: deps.settings, state: deps.state, isConnected, tokenExpiresAt },
        companyId,
        now().toISOString(),
      );
      const connectors = await Promise.all(
        health.map(async (row) => {
          const auth = deps.registry.get(row.connectorId)?.definition.auth ?? 'none';
          const [settings, state, connected] = await Promise.all([
            deps.settings.get(companyId, row.connectorId),
            deps.state.get(companyId, row.connectorId),
            isConnected(companyId, row.connectorId),
          ]);
          return {
            ...row,
            auth,
            connected,
            enabled: settings?.enabled === true,
            paused: state.paused,
            oauthAvailable: auth === 'oauth2' && deps.oauthConfigured.has(row.connectorId),
          };
        }),
      );
      return { connectors };
    }),
  );

  router.post(
    `${CONNECTORS_PATH}/oauth/complete`,
    ...chain,
    handle(async (req, res) => {
      const companyId = companyOf(res);
      if (!deps.oauth) throw new ConnectorError('validation', 'OAuth is not configured');
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body.state !== 'string' || body.state.length < 16 || body.state.length > 256) {
        throw new ConnectorError('validation', 'state is missing');
      }
      if (typeof body.code !== 'string') throw new ConnectorError('validation', 'code is missing');
      const done = await deps.oauth.completeConnect(body.state, body.code, companyId);
      const current = await deps.settings.get(companyId, done.connectorId);
      await deps.registry.enable(companyId, done.connectorId, current?.config ?? {});
      await deps.state.clear(companyId, done.connectorId);
      return { connectorId: done.connectorId, connected: true };
    }),
  );

  router.post(
    `${CONNECTORS_PATH}/:id/api-key`,
    ...chain,
    handle(async (req, res) => {
      const companyId = companyOf(res);
      const id = connectorIdOf(req);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      if (apiKey.length === 0 || apiKey.length > MAX_API_KEY) throw new ConnectorError('validation', 'API key is missing');
      return deps.admin.connectApiKey(companyId, id, apiKey, plainConfig(body.config));
    }),
  );

  router.post(
    `${CONNECTORS_PATH}/:id/oauth/start`,
    ...chain,
    handle(async (_req, res) => {
      const companyId = companyOf(res);
      const id = connectorIdOf(_req);
      if (!deps.oauth || !deps.oauthConfigured.has(id)) throw new ConnectorError('validation', 'OAuth is not configured for this connector');
      return deps.admin.startOAuth(companyId, id);
    }),
  );

  router.post(
    `${CONNECTORS_PATH}/:id/test`,
    ...chain,
    handle(async (req, res) => deps.admin.test(companyOf(res), connectorIdOf(req))),
  );

  router.post(
    `${CONNECTORS_PATH}/:id/pause`,
    ...chain,
    handle(async (req, res) => deps.admin.pause(companyOf(res), connectorIdOf(req))),
  );

  router.post(
    `${CONNECTORS_PATH}/:id/resume`,
    ...chain,
    handle(async (req, res) => deps.admin.resume(companyOf(res), connectorIdOf(req))),
  );

  router.delete(
    `${CONNECTORS_PATH}/:id`,
    ...chain,
    handle(async (req, res) => deps.admin.disconnect(companyOf(res), connectorIdOf(req))),
  );

  return router;
}
