/**
 * PostgreSQL bridge rows (#359), over connector_bridges in migration 0036. Every query runs inside withTenant for
 * the bridge's company, so row-level security applies, and the company id is also filtered on explicitly. The
 * secret arrives here already sealed; this file never sees it in plain text.
 */
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import { isBridgeEvent, type BridgeEvent } from './events.ts';
import type { BridgeRow, BridgeRowStore } from './bridge-store.ts';

interface Row {
  company_id: string;
  bridge_id: string;
  label: string;
  connector_id: string;
  allowed_actions: string[];
  secret_sealed: string;
  key_version: string;
  outbound_url: string | null;
  outbound_events: string[];
  created_by: string | null;
  created_at: Date | string;
}

const COLUMNS = `company_id, bridge_id, label, connector_id, allowed_actions, secret_sealed, key_version,
  outbound_url, outbound_events, created_by, created_at`;

function toRow(r: Row): BridgeRow {
  return {
    companyId: r.company_id,
    bridgeId: r.bridge_id,
    label: r.label,
    connectorId: r.connector_id,
    allowedActions: [...(r.allowed_actions ?? [])],
    secretSealed: r.secret_sealed,
    keyVersion: r.key_version,
    outboundUrl: r.outbound_url,
    outboundEvents: (r.outbound_events ?? []).filter(isBridgeEvent),
    createdBy: r.created_by,
    createdAt: (r.created_at instanceof Date ? r.created_at : new Date(r.created_at)).toISOString(),
  };
}

export function createPostgresBridgeRowStore(options: { pool: TenantPool }): BridgeRowStore {
  const pool = options?.pool;
  if (!pool || typeof pool.connect !== 'function') throw new TypeError('pool_required');

  return {
    async insert(row: BridgeRow) {
      await withTenant(pool, row.companyId, async (client) => {
        await client.query(
          `INSERT INTO connector_bridges (${COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [row.companyId, row.bridgeId, row.label, row.connectorId, row.allowedActions, row.secretSealed, row.keyVersion,
            row.outboundUrl, row.outboundEvents, row.createdBy, row.createdAt],
        );
      });
    },
    async get(companyId: string, bridgeId: string) {
      return withTenant(pool, companyId, async (client) => {
        const result = await client.query<Row>(`SELECT ${COLUMNS} FROM connector_bridges WHERE company_id = $1 AND bridge_id = $2`, [companyId, bridgeId]);
        return result.rows[0] ? toRow(result.rows[0]) : null;
      });
    },
    async list(companyId: string) {
      return withTenant(pool, companyId, async (client) => {
        const result = await client.query<Row>(`SELECT ${COLUMNS} FROM connector_bridges WHERE company_id = $1 ORDER BY created_at`, [companyId]);
        return result.rows.map(toRow);
      });
    },
    async remove(companyId: string, bridgeId: string) {
      return withTenant(pool, companyId, async (client) => {
        const result = await client.query<{ bridge_id: string }>(
          `DELETE FROM connector_bridges WHERE company_id = $1 AND bridge_id = $2 RETURNING bridge_id`,
          [companyId, bridgeId],
        );
        return result.rows.length > 0;
      });
    },
    async withEvent(companyId: string, event: BridgeEvent) {
      return withTenant(pool, companyId, async (client) => {
        const result = await client.query<Row>(
          `SELECT ${COLUMNS} FROM connector_bridges
            WHERE company_id = $1 AND outbound_url IS NOT NULL AND $2 = ANY(outbound_events)`,
          [companyId, event],
        );
        return result.rows.map(toRow);
      });
    },
  };
}
