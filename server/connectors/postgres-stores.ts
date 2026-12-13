/**
 * PostgreSQL stores for the connector platform (#351, #353), over the tables in migration 0034.
 *
 * Every read and write runs through withTenant, so the session carries the company and the row-level policy
 * applies. The company id is also filtered on explicitly. Credentials arrive here already sealed by the
 * CredentialVault; this file never sees plaintext. The OAuth pending store keeps only the SHA-256 of the
 * state value and needs the signed-in company to read a row back.
 */
import { createHash } from 'node:crypto';
import { withTenant, type TenantPool } from '../infrastructure/database/tenant-context.ts';
import type { CompanyConnectorSettings, SettingsStore } from './registry.ts';
import type { CredentialRow, CredentialStore } from './vault/credential-vault.ts';
import type { PendingConnect, PendingStore } from './vault/oauth-flow.ts';
import { EMPTY_STATE, type ConnectorState, type ConnectorStateStore } from './admin/state.ts';

export interface ConnectorStores {
  settings: SettingsStore;
  credentials: CredentialStore;
  state: ConnectorStateStore;
  pending: PendingStore;
}

const iso = (value: Date | string | null): string | null =>
  value === null ? null : (value instanceof Date ? value : new Date(value)).toISOString();

export function hashState(state: string): string {
  return createHash('sha256').update(state, 'utf8').digest('hex');
}

export function createPostgresConnectorStores(options: { pool: TenantPool }): ConnectorStores {
  const pool = options?.pool;
  if (!pool || typeof pool.connect !== 'function') throw new TypeError('pool_required');

  const settings: SettingsStore = {
    async get(companyId, connectorId) {
      return withTenant(pool, companyId, async (client) => {
        const result = await client.query<{ enabled: boolean; config: CompanyConnectorSettings['config'] }>(
          `SELECT enabled, config FROM connector_company_settings WHERE company_id = $1 AND connector_id = $2`,
          [companyId, connectorId],
        );
        const row = result.rows[0];
        return row ? { enabled: row.enabled, config: { ...(row.config ?? {}) } } : null;
      });
    },
    async set(companyId, connectorId, value) {
      await withTenant(pool, companyId, async (client) => {
        await client.query(
          `INSERT INTO connector_company_settings (company_id, connector_id, enabled, config, updated_at)
           VALUES ($1, $2, $3, $4::jsonb, now())
           ON CONFLICT (company_id, connector_id)
           DO UPDATE SET enabled = EXCLUDED.enabled, config = EXCLUDED.config, updated_at = now()`,
          [companyId, connectorId, value.enabled, JSON.stringify(value.config ?? {})],
        );
      });
    },
  };

  const credentials: CredentialStore = {
    async get(companyId, connectorId) {
      return withTenant(pool, companyId, async (client) => {
        const result = await client.query<{ sealed: string; key_version: string; saved_at: Date | string }>(
          `SELECT sealed, key_version, saved_at FROM connector_credentials WHERE company_id = $1 AND connector_id = $2`,
          [companyId, connectorId],
        );
        const row = result.rows[0];
        if (!row) return null;
        const savedAt = row.saved_at instanceof Date ? row.saved_at : new Date(row.saved_at);
        const out: CredentialRow = { companyId, connectorId, sealed: row.sealed, keyVersion: row.key_version, savedAt: savedAt.getTime() };
        return out;
      });
    },
    async put(row) {
      await withTenant(pool, row.companyId, async (client) => {
        await client.query(
          `INSERT INTO connector_credentials (company_id, connector_id, sealed, key_version, saved_at)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (company_id, connector_id)
           DO UPDATE SET sealed = EXCLUDED.sealed, key_version = EXCLUDED.key_version, saved_at = EXCLUDED.saved_at`,
          [row.companyId, row.connectorId, row.sealed, row.keyVersion, new Date(row.savedAt)],
        );
      });
    },
    async remove(companyId, connectorId) {
      await withTenant(pool, companyId, async (client) => {
        await client.query(`DELETE FROM connector_credentials WHERE company_id = $1 AND connector_id = $2`, [companyId, connectorId]);
      });
    },
  };

  const readState = async (companyId: string, connectorId: string): Promise<ConnectorState> =>
    withTenant(pool, companyId, async (client) => {
      const result = await client.query<{
        paused: boolean;
        last_success_at: Date | string | null;
        last_error_code: string | null;
        error_count: number;
      }>(
        `SELECT paused, last_success_at, last_error_code, error_count FROM connector_state WHERE company_id = $1 AND connector_id = $2`,
        [companyId, connectorId],
      );
      const row = result.rows[0];
      if (!row) return { ...EMPTY_STATE };
      return { paused: row.paused, lastSuccessAt: iso(row.last_success_at), lastErrorCode: row.last_error_code, errorCount: row.error_count };
    });

  const state: ConnectorStateStore = {
    get: readState,
    async update(companyId, connectorId, change) {
      return withTenant(pool, companyId, async (client) => {
        // Lock the row (or the absence of it) for the read-modify-write.
        await client.query(
          `INSERT INTO connector_state (company_id, connector_id) VALUES ($1, $2) ON CONFLICT (company_id, connector_id) DO NOTHING`,
          [companyId, connectorId],
        );
        const current = await client.query<{
          paused: boolean;
          last_success_at: Date | string | null;
          last_error_code: string | null;
          error_count: number;
        }>(
          `SELECT paused, last_success_at, last_error_code, error_count FROM connector_state
            WHERE company_id = $1 AND connector_id = $2 FOR UPDATE`,
          [companyId, connectorId],
        );
        const row = current.rows[0];
        const next = change({
          paused: row.paused,
          lastSuccessAt: iso(row.last_success_at),
          lastErrorCode: row.last_error_code,
          errorCount: row.error_count,
        });
        await client.query(
          `UPDATE connector_state SET paused = $3, last_success_at = $4, last_error_code = $5, error_count = $6, updated_at = now()
            WHERE company_id = $1 AND connector_id = $2`,
          [companyId, connectorId, next.paused, next.lastSuccessAt, next.lastErrorCode, next.errorCount],
        );
        return { ...next };
      });
    },
    async clear(companyId, connectorId) {
      await withTenant(pool, companyId, async (client) => {
        await client.query(`DELETE FROM connector_state WHERE company_id = $1 AND connector_id = $2`, [companyId, connectorId]);
      });
    },
  };

  const pending: PendingStore = {
    async put(stateValue, row) {
      await withTenant(pool, row.companyId, async (client) => {
        // Expired connects for this company are removed as new ones start.
        await client.query(`DELETE FROM connector_oauth_pending WHERE company_id = $1 AND expires_at < now()`, [row.companyId]);
        await client.query(
          `INSERT INTO connector_oauth_pending (state_hash, company_id, connector_id, verifier, expires_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [hashState(stateValue), row.companyId, row.connectorId, row.verifier, new Date(row.expiresAt)],
        );
      });
    },
    async take(stateValue, companyId) {
      // Fail closed: without the signed-in company there is no tenant session to read the row in.
      if (companyId === undefined) return null;
      return withTenant(pool, companyId, async (client) => {
        const result = await client.query<{ company_id: string; connector_id: string; verifier: string; expires_at: Date | string }>(
          `DELETE FROM connector_oauth_pending WHERE state_hash = $1 AND company_id = $2
           RETURNING company_id, connector_id, verifier, expires_at`,
          [hashState(stateValue), companyId],
        );
        const row = result.rows[0];
        if (!row) return null;
        const expires = row.expires_at instanceof Date ? row.expires_at : new Date(row.expires_at);
        const out: PendingConnect = { companyId: row.company_id, connectorId: row.connector_id, verifier: row.verifier, expiresAt: expires.getTime() };
        return out;
      });
    },
  };

  return { settings, credentials, state, pending };
}
