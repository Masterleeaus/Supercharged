/**
 * Connector health for one company, as a plain function other modules can read (#383 Task 2).
 *
 * The connector admin routes and the internal MCP tool `connectors.health` read the same rows. The connector
 * wiring sets the lister once at startup; until then (or when connectors are off) it is null and the MCP tool
 * is not offered. Nothing here returns or logs a secret: tokens are read only for their expiry time.
 */
import type { ConnectorRouteDeps } from './routes.ts';
import { loadCompanyHealth } from './company-health.ts';
import type { ConnectorHealth } from './health.ts';

type HealthDeps = Pick<ConnectorRouteDeps, 'registry' | 'settings' | 'state' | 'credentials' | 'vault'>;

export function connectorIsConnected(deps: HealthDeps) {
  return async (companyId: string, connectorId: string): Promise<boolean> => {
    if (deps.registry.get(connectorId)?.definition.auth === 'none') return (await deps.settings.get(companyId, connectorId))?.enabled === true;
    return (await deps.credentials.get(companyId, connectorId)) !== null;
  };
}

export function connectorTokenExpiresAt(deps: HealthDeps) {
  return async (companyId: string, connectorId: string): Promise<string | null> => {
    if (deps.registry.get(connectorId)?.definition.auth !== 'oauth2') return null;
    try {
      const creds = await deps.vault.load(companyId, connectorId);
      return creds?.type === 'oauth2' && creds.expiresAt !== undefined ? new Date(creds.expiresAt).toISOString() : null;
    } catch {
      // A credential that no longer opens (for example after a key change) reads as no expiry; test shows the fault.
      return null;
    }
  };
}

export type CompanyHealthLister = (companyId: string) => Promise<ConnectorHealth[]>;

export function createCompanyHealthLister(deps: HealthDeps, now: () => Date = () => new Date()): CompanyHealthLister {
  const isConnected = connectorIsConnected(deps);
  const tokenExpiresAt = connectorTokenExpiresAt(deps);
  return (companyId) =>
    loadCompanyHealth({ registry: deps.registry, settings: deps.settings, state: deps.state, isConnected, tokenExpiresAt }, companyId, now().toISOString());
}

let current: CompanyHealthLister | null = null;

export function setCompanyHealthLister(lister: CompanyHealthLister | null): void {
  current = lister;
}

export function companyHealthLister(): CompanyHealthLister | null {
  return current;
}
