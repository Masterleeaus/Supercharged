// PostgreSQL persistence for contact consent (issue #553). Table comms_consent_events (migration 0033).
// Every read and write runs through withTenant, so the session carries the company and the row-level
// policy applies. The company id is also filtered on explicitly. Rows are append-only.

import { withTenant, type TenantPool, type TenantQueryClient } from '../../infrastructure/database/tenant-context.ts';
import type { Channel, ConsentSource } from './consent.ts';
import type { ConsentAction, ConsentPersistence, StoredConsentEvent } from './consent-store.ts';

export interface PostgresConsentOptions {
  /** The app pool. Each call takes its own connection through withTenant. */
  pool: TenantPool;
  /** Internal composition only: use an already-pinned tenant transaction. */
  run?: <T>(companyId: string, work: (client: TenantQueryClient) => Promise<T>) => Promise<T>;
}

interface ConsentRow {
  channel: Channel | 'all';
  action: ConsentAction;
  source: ConsentSource;
  timezone: string | null;
  occurred_at: Date | string;
}

export function createPostgresConsentPersistence(options: PostgresConsentOptions): ConsentPersistence {
  const pool = options?.pool;
  if (!pool || typeof pool.connect !== 'function') throw new TypeError('pool_required');

  const run = options.run ?? (<T>(companyId: string, work: (client: TenantQueryClient) => Promise<T>) => withTenant(pool, companyId, work));
  return {
    async append(event) {
      await run(event.companyId, async (client) => {
        await client.query(
          `INSERT INTO comms_consent_events (company_id, channel, address, action, source, timezone, occurred_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [event.companyId, event.channel, event.address, event.action, event.source, event.timezone, event.at],
        );
      });
    },

    async load(companyId, channel, address): Promise<StoredConsentEvent[]> {
      return run(companyId, async (client) => {
        const result = await client.query<ConsentRow>(
          `SELECT channel, action, source, timezone, occurred_at
             FROM comms_consent_events
            WHERE company_id = $1 AND address = $2 AND (channel = $3 OR channel = 'all')
            ORDER BY occurred_at, id`,
          [companyId, address, channel],
        );
        return result.rows.map((row) => ({
          channel: row.channel,
          action: row.action,
          source: row.source,
          timezone: row.timezone,
          at: row.occurred_at instanceof Date ? row.occurred_at : new Date(row.occurred_at),
        }));
      });
    },
  };
}
