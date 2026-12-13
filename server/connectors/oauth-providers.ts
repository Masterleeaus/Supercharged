/**
 * OAuth 2.0 endpoints for the connectors that use it (#351), and the per-deployment app credentials.
 *
 * Endpoints are the vendors' published ones (checked 13 December 2026: Google and Microsoft identity docs,
 * developer.getjobber.com app authorization, developer.servicem8.com authentication). Scopes come from each
 * connector's manifest, except Jobber, which sets scopes on the app in its Developer Center.
 *
 * Client id and secret come from the environment, CONNECTOR_<ID>_CLIENT_ID and CONNECTOR_<ID>_CLIENT_SECRET
 * (id upper-cased, dashes as underscores). A connector without both is not offered for OAuth connect.
 * The redirect goes to the app page /app/connectors/callback, which hands the code to the signed-in API.
 */
import type { OAuthProviderConfig } from './vault/oauth-flow.ts';

export interface OAuthEndpoints {
  authorizeUrl: string;
  tokenUrl: string;
  revokeUrl?: string;
  /** False when the vendor configures scopes on the app instead of the request. */
  sendScopes: boolean;
  authorizeParams?: Record<string, string>;
}

export const OAUTH_ENDPOINTS: Readonly<Record<string, OAuthEndpoints>> = Object.freeze({
  'google-calendar': {
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    revokeUrl: 'https://oauth2.googleapis.com/revoke',
    sendScopes: true,
    // Without these Google returns no refresh token, so the connection would end after an hour.
    authorizeParams: { access_type: 'offline', prompt: 'consent' },
  },
  'outlook-calendar': {
    authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    sendScopes: true,
  },
  jobber: {
    authorizeUrl: 'https://api.getjobber.com/api/oauth/authorize',
    tokenUrl: 'https://api.getjobber.com/api/oauth/token',
    sendScopes: false,
  },
  servicem8: {
    authorizeUrl: 'https://go.servicem8.com/oauth/authorize',
    tokenUrl: 'https://go.servicem8.com/oauth/access_token',
    sendScopes: true,
  },
});

export const CONNECTOR_OAUTH_CALLBACK_PATH = '/app/connectors/callback';

export function connectorEnvPrefix(connectorId: string): string {
  return `CONNECTOR_${connectorId.toUpperCase().replace(/-/g, '_')}`;
}

/**
 * Builds the provider map for every oauth2 connector that has endpoints here and app credentials in the
 * environment. appUrl is the public app origin (APP_URL). Returns an empty map when appUrl is not https.
 */
export function oauthProvidersFromEnv(
  connectors: ReadonlyArray<{ id: string; auth: string; requiredScopes: readonly string[] }>,
  env: Readonly<Record<string, string | undefined>>,
  appUrl: string | undefined,
): Map<string, OAuthProviderConfig> {
  const providers = new Map<string, OAuthProviderConfig>();
  let origin: string;
  try {
    const parsed = new URL(appUrl ?? '');
    if (parsed.protocol !== 'https:') return providers;
    origin = parsed.origin;
  } catch {
    return providers;
  }
  for (const connector of connectors) {
    if (connector.auth !== 'oauth2') continue;
    const endpoints = OAUTH_ENDPOINTS[connector.id];
    if (!endpoints) continue;
    const prefix = connectorEnvPrefix(connector.id);
    const clientId = env[`${prefix}_CLIENT_ID`]?.trim();
    const clientSecret = env[`${prefix}_CLIENT_SECRET`]?.trim();
    if (!clientId || !clientSecret) continue;
    providers.set(connector.id, {
      connectorId: connector.id,
      authorizeUrl: endpoints.authorizeUrl,
      tokenUrl: endpoints.tokenUrl,
      ...(endpoints.revokeUrl ? { revokeUrl: endpoints.revokeUrl } : {}),
      clientId,
      clientSecret,
      redirectUri: `${origin}${CONNECTOR_OAUTH_CALLBACK_PATH}`,
      scopes: endpoints.sendScopes ? [...connector.requiredScopes] : [],
      ...(endpoints.authorizeParams ? { authorizeParams: { ...endpoints.authorizeParams } } : {}),
    });
  }
  return providers;
}
