/**
 * Production wiring for the connector admin API (#351, #353).
 *
 * Off unless CONNECTORS_ENABLED is on. Needs a PostgreSQL pool (settings, sealed credentials, state and pending
 * OAuth connects live in migration 0034, all under row-level security) and the secret keyring that seals
 * credentials (CHATBOT_SECRET_KEY, see secret-box.ts). Without either it returns null and nothing is mounted.
 *
 * Each connector is still gated by its own manifest flag, read from the environment upper-cased
 * (connector_google_calendar -> CONNECTOR_GOOGLE_CALENDAR). OAuth connect is offered only where the app
 * credentials are set (oauth-providers.ts).
 *
 * Outbound calls (token exchange, refresh, revoke and calendar APIs) go through the pinned HTTP client, which
 * refuses private addresses and never follows redirects.
 */
import { featureEnabled } from '../lib/feature-flags.ts';
import type { HttpClient } from '../modules/chatbot/contracts/http.ts';
import { createSecretBox, type SecretBox } from '../modules/chatbot/secrets/secret-box.ts';
import type { TenantPool } from '../infrastructure/database/tenant-context.ts';
import { createConnectorAdmin } from './admin/actions.ts';
import type { ConnectorRouteDeps } from './admin/routes.ts';
import { buildConnectorRegistry, createConnectorImplementations } from './bootstrap.ts';
import { oauthProvidersFromEnv } from './oauth-providers.ts';
import { createPostgresConnectorStores } from './postgres-stores.ts';
import type { AuditSink, ConnectorAuditRecord } from './sdk/audit.ts';
import { ConnectorError, type ConnectorCredentials } from './sdk/contract.ts';
import { CredentialVault } from './vault/credential-vault.ts';
import { createOAuthFlow, type FormPoster } from './vault/oauth-flow.ts';

const TOKEN_TIMEOUT_MS = 15_000;

type Env = Readonly<Record<string, string | undefined>>;

/** Posts an application/x-www-form-urlencoded body and parses a JSON answer. A body that is not JSON reads as null. */
export function createHttpFormPoster(http: HttpClient, timeoutMs = TOKEN_TIMEOUT_MS): FormPoster {
  return {
    async postForm(url, form) {
      const res = await http({
        method: 'POST',
        url,
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams(form).toString(),
        timeoutMs,
        redirect: 'manual',
      });
      let body: unknown = null;
      try {
        body = res.body.length > 0 ? JSON.parse(res.body) : null;
      } catch {
        body = null;
      }
      return { status: res.status, body };
    },
  };
}

/** Writes one audit line per connector action. The payload is left out: it is redacted already, but not needed. */
export function createConnectorAuditSink(write: (entry: {
  action: 'connector.action';
  resourceType: string;
  resourceId: string;
  metadata: Record<string, unknown>;
}) => Promise<void>): AuditSink {
  return async (record: ConnectorAuditRecord) => {
    await write({
      action: 'connector.action',
      resourceType: 'connector',
      resourceId: record.connector,
      metadata: {
        companyId: record.companyId,
        connectorAction: record.action,
        outcome: record.outcome,
        errorCode: record.errorCode,
        attempts: record.attempts,
        durationMs: record.durationMs,
      },
    });
  };
}

export interface ConnectorWiringOptions {
  pool: TenantPool | null | undefined;
  repoRoot: string;
  http: HttpClient;
  fetch: typeof fetch;
  audit: AuditSink;
  env?: Env;
}

export function connectorsEnabled(env: Env = process.env): boolean {
  return featureEnabled('CONNECTORS_ENABLED', false, env as Record<string, string | undefined>);
}

/** Builds the admin API dependencies, or returns null when connectors are off or not configured. */
/** The admin API's dependencies plus what the bridge routes (#359) reuse. */
export type ConnectorWiring = ConnectorRouteDeps & {
  box: SecretBox;
  credentialsFor(companyId: string, connectorId: string): Promise<ConnectorCredentials>;
};

export function buildConnectorRouteDeps(options: ConnectorWiringOptions): ConnectorWiring | null {
  const env = options.env ?? process.env;
  if (!connectorsEnabled(env) || !options.pool) return null;

  const box = createSecretBox({ env: env as Record<string, string | undefined> });
  const stores = createPostgresConnectorStores({ pool: options.pool });
  // Jobber's GraphQL API needs a dated version header. Without JOBBER_API_VERSION the Jobber connector is left
  // out (the registry reports it as skipped) rather than sent with a guessed version.
  const jobberApiVersion = env.JOBBER_API_VERSION?.trim() ?? '';
  const implementations = createConnectorImplementations({ http: options.http, fetch: options.fetch, jobberApiVersion });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jobberApiVersion)) implementations.delete('jobber');
  const registry = buildConnectorRegistry({
    repoRoot: options.repoRoot,
    implementations,
    isFlagOn: (flag) => featureEnabled(flag.toUpperCase(), false, env as Record<string, string | undefined>),
    settings: stores.settings,
  });
  const vault = new CredentialVault(box, stores.credentials);
  const providers = oauthProvidersFromEnv(
    registry.registered().map((r) => ({ id: r.manifest.id, auth: r.manifest.auth, requiredScopes: r.manifest.requiredScopes })),
    env,
    env.APP_URL,
  );
  const oauth = providers.size > 0 ? createOAuthFlow({ providers, vault, pending: stores.pending, poster: createHttpFormPoster(options.http) }) : null;

  const credentialsFor = async (companyId: string, connectorId: string): Promise<ConnectorCredentials> => {
    if (registry.get(connectorId)?.definition.auth === 'none') return { type: 'none' };
    const creds = oauth && providers.has(connectorId) ? await oauth.credentialsFor(companyId, connectorId) : await vault.load(companyId, connectorId);
    if (!creds) throw new ConnectorError('auth', 'connector is not connected');
    if (creds.type === 'api_key') return { type: 'api_key', apiKey: creds.apiKey };
    return {
      type: 'oauth2',
      accessToken: creds.accessToken,
      ...(creds.tokenType ? { tokenType: creds.tokenType } : {}),
      ...(creds.expiresAt !== undefined ? { expiresAt: creds.expiresAt } : {}),
    };
  };

  const admin = createConnectorAdmin({
    registry,
    vault,
    state: stores.state,
    audit: options.audit,
    credentialsFor,
    ...(oauth
      ? {
          beginOAuth: (companyId: string, connectorId: string) => oauth.beginConnect(companyId, connectorId),
          // A connector with no OAuth app configured still has its local copy removed.
          revokeOAuth: (companyId: string, connectorId: string) =>
            providers.has(connectorId) ? oauth.revoke(companyId, connectorId) : vault.remove(companyId, connectorId),
        }
      : {}),
  });

  return {
    registry,
    settings: stores.settings,
    state: stores.state,
    credentials: stores.credentials,
    vault,
    admin,
    oauth,
    oauthConfigured: new Set(providers.keys()),
    box,
    credentialsFor,
  };
}
