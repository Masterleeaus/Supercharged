/**
 * Commit each durable runner store operation independently, using the native
 * tenant boundary. Never hold a transaction open across an action dispatch.
 * Caller still owns live authorization, canonical facts and domain effects.
 * Requires registered candidate migrations before production use.
 */
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import { createDefinitionStore } from './definition-store.ts';
import { createDurableClaims } from './durable-claims.ts';
import type { DurableRunnerDeps } from './durable-runner.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function createTenantRunnerPorts(pool: TenantPool, companyId: string): Pick<DurableRunnerDeps, 'definitions' | 'claims'> {
  if (typeof companyId !== 'string' || !UUID.test(companyId)) throw new TypeError('canonical company UUID required');
  function transaction<T>(requested: string, work: (db: SqlExecutor) => Promise<T>): Promise<T> {
    if (requested !== companyId) throw new Error('Smart Task runner company mismatch');
    return withTenant(pool, companyId, client => {
      // Both stores use SELECT/RETURNING and inspect rows, never rowCount.
      // Preserve the restricted client's binding and do not expose the pool.
      const executor: SqlExecutor = {
        async query(sql, values) {
          const result = await client.query<Record<string, unknown>>(sql, [...values]);
          return { rows: result.rows, rowCount: null };
        },
      };
      return work(executor);
    });
  }
  return {
    definitions: {
      current: (co, id) => transaction(co, db => createDefinitionStore(db).current(co, id)),
    },
    claims: {
      claim: identity => transaction(identity.companyId, db => createDurableClaims(db).claim(identity)),
      get: (co, key) => transaction(co, db => createDurableClaims(db).get(co, key)),
      advance: (co, key, revision, command) => transaction(co, db => createDurableClaims(db).advance(co, key, revision, command)),
    },
  };
}
