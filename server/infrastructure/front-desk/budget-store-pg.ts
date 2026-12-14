/** Postgres store for the Free hosted AI spending cap (migrations/0038_tzfd_free_ai_budget.sql, Front Desk #542).
 *
 * Reserve and settle each run in one transaction. Ledger rows are locked with SELECT ... FOR UPDATE in a fixed
 * order (company, global, site: the scope names sort that way), so two calls never deadlock and two calls for the
 * same site, company or month can never both see room that only one of them fits in. The connection row is read
 * FOR SHARE in the same transaction, so a site disconnected while a call is being admitted is refused.
 * Runs on the owner pool, like the AI endpoint's other pre-tenant reads. The company usage read runs in the tenant.
 */
import type {Caps, FreeAiBudgetStore, LedgerRow, RefusalReason, Reservation, Settlement} from './free-ai-budget.ts';
import type {InTenant, PgPool} from './store-pg.ts';

const SCOPES = ['company', 'global', 'site'] as const;
type Row = Record<string, unknown>;
type Q = (text: string, values?: unknown[]) => Promise<{rows: Row[]; rowCount?: number | null}>;
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const num = (v: unknown): number => (typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : 0);

export function createPostgresFreeAiBudgetStore({pool, inTenant}: {pool: PgPool; inTenant: InTenant}): FreeAiBudgetStore {
 async function tx<T>(fn: (q: Q) => Promise<{commit: boolean; value: T}>): Promise<T> {
  const client = await pool.connect();
  try {
   await client.query('BEGIN');
   const out = await fn(async (text, values) => (await client.query(text, values)) as {rows: Row[]; rowCount?: number | null});
   await client.query(out.commit ? 'COMMIT' : 'ROLLBACK');
   return out.value;
  } catch (error) {
   await client.query('ROLLBACK').catch(() => undefined);
   throw error;
  } finally {
   client.release();
  }
 }

 const scopeIds = (r: {siteId: string; companyId: string}) => ({company: r.companyId, global: '*', site: r.siteId});

 async function moveLedger(q: Q, period: string, ids: {company: string; global: string; site: string}, reservedDelta: string, spentDelta: string) {
  for (const scope of SCOPES) {
   await q(
    `UPDATE tzfd_ai_budget_ledger
     SET reserved_micro = GREATEST(reserved_micro + $4::bigint, 0), spent_micro = spent_micro + $5::bigint, updated_at = now()
     WHERE period = $1 AND scope = $2 AND scope_id = $3`,
    [period, scope, ids[scope], reservedDelta, spentDelta],
   );
  }
 }

 return {
  reserve: (r: Reservation, caps: Caps) => tx<{ok: true} | {ok: false; reason: RefusalReason}>(async (q) => {
   const refuse = (reason: RefusalReason) => ({commit: false, value: {ok: false as const, reason}});
   const conn = await q(
    `SELECT 1 FROM tzfd_site_connections
     WHERE id = $1::uuid AND site_id = $2 AND company_id = $3::uuid AND status = 'active' FOR SHARE`,
    [r.connectionId, r.siteId, r.companyId],
   );
   if (conn.rows.length !== 1) return refuse('connection_inactive');
   const control = await q(`SELECT enabled FROM tzfd_ai_controls WHERE name = 'free_ai'`);
   if (control.rows[0] && control.rows[0].enabled === false) return refuse('paused');
   const dup = await q(`SELECT 1 FROM tzfd_ai_usage_receipts WHERE idempotency_key = $1`, [r.idempotencyKey]);
   if (dup.rows.length > 0) return refuse('duplicate');

   const ids = scopeIds(r);
   await q(
    `INSERT INTO tzfd_ai_budget_ledger (period, scope, scope_id, company_id)
     VALUES ($1, 'company', $2, $4::uuid), ($1, 'global', '*', NULL), ($1, 'site', $3, $4::uuid)
     ON CONFLICT (period, scope, scope_id) DO NOTHING`,
    // The company id goes in twice: as the text scope id and as the uuid column (one parameter cannot be both).
    [r.period, r.companyId, r.siteId, r.companyId],
   );
   const locked = await q(
    `SELECT scope, scope_id, company_id::text AS company_id, reserved_micro, spent_micro, requests
     FROM tzfd_ai_budget_ledger
     WHERE period = $1 AND ((scope = 'company' AND scope_id = $2) OR (scope = 'global' AND scope_id = '*') OR (scope = 'site' AND scope_id = $3))
     ORDER BY scope, scope_id FOR UPDATE`,
    [r.period, r.companyId, r.siteId],
   );
   const by = new Map(locked.rows.map((x) => [str(x.scope), x]));
   const site = by.get('site');
   const company = by.get('company');
   const global = by.get('global');
   if (!site || !company || !global) throw new Error('Free AI ledger rows missing after insert');
   // A site row belongs to the company that first used it this month. A site re-paired to another company keeps its row.
   if (str(site.company_id) !== r.companyId) return refuse('connection_inactive');
   const used = (x: Row) => num(x.reserved_micro) + num(x.spent_micro);
   if (num(site.requests) >= caps.siteRequests) return refuse('site_requests');
   if (used(site) + r.estimateMicro > caps.siteMicro) return refuse('site_cap');
   if (used(company) + r.estimateMicro > caps.companyMicro) return refuse('company_cap');
   if (used(global) + r.estimateMicro > caps.globalMicro) return refuse('global_cap');

   await moveLedger(q, r.period, ids, String(r.estimateMicro), '0');
   await q(`UPDATE tzfd_ai_budget_ledger SET requests = requests + 1 WHERE period = $1 AND scope = 'site' AND scope_id = $2`, [r.period, r.siteId]);
   const inserted = await q(
    `INSERT INTO tzfd_ai_usage_receipts (id, idempotency_key, period, site_id, company_id, connection_id, feature, purpose,
       provider, model, price_version, input_nano_usd, output_nano_usd, fx_ppm, attempt,
       estimate_in_tokens, estimate_out_tokens, estimate_micro)
     VALUES ($1::uuid, $2, $3, $4, $5::uuid, $6::uuid, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
    [r.receiptId, r.idempotencyKey, r.period, r.siteId, r.companyId, r.connectionId, r.feature, r.purpose,
     r.provider, r.model, r.priceVersion, r.inputNanoUsd, r.outputNanoUsd, r.fxPpm, r.attempt,
     r.estimateInputTokens, r.estimateOutputTokens, r.estimateMicro],
   );
   if (inserted.rows.length !== 1) return refuse('duplicate');
   return {commit: true, value: {ok: true as const}};
  }),

  settle: (receiptId: string, s: Settlement) => tx(async (q) => {
   const done = await q(
    `UPDATE tzfd_ai_usage_receipts
     SET status = $2, actual_micro = $3, tokens_in = $4, tokens_out = $5, embedding_tokens = $6, usage_reported = $7,
         model_version = $8, provider_request_id = $9, outcome = $10, settled_at = now()
     WHERE id = $1::uuid AND status = 'reserved'
     RETURNING period, site_id, company_id::text AS company_id, estimate_micro`,
    [receiptId, s.status, s.actualMicro, s.tokensIn, s.tokensOut, s.embeddingTokens, s.usageReported,
     s.modelVersion, s.providerRequestId, s.outcome.slice(0, 40)],
   );
   const rec = done.rows[0];
   if (!rec) return {commit: false, value: false};
   await q(
    `SELECT 1 FROM tzfd_ai_budget_ledger
     WHERE period = $1 AND ((scope = 'company' AND scope_id = $2) OR (scope = 'global' AND scope_id = '*') OR (scope = 'site' AND scope_id = $3))
     ORDER BY scope, scope_id FOR UPDATE`,
    [str(rec.period), str(rec.company_id), str(rec.site_id)],
   );
   await moveLedger(q, str(rec.period), {company: str(rec.company_id), global: '*', site: str(rec.site_id)}, `-${num(rec.estimate_micro)}`, String(s.actualMicro));
   return {commit: true, value: true};
  }),

  release: (receiptId: string, outcome: string) => tx(async (q) => {
   const done = await q(
    `UPDATE tzfd_ai_usage_receipts SET status = 'released', actual_micro = 0, outcome = $2, settled_at = now()
     WHERE id = $1::uuid AND status = 'reserved'
     RETURNING period, site_id, company_id::text AS company_id, estimate_micro`,
    [receiptId, outcome.slice(0, 40)],
   );
   const rec = done.rows[0];
   if (!rec) return {commit: false, value: false};
   await q(
    `SELECT 1 FROM tzfd_ai_budget_ledger
     WHERE period = $1 AND ((scope = 'company' AND scope_id = $2) OR (scope = 'global' AND scope_id = '*') OR (scope = 'site' AND scope_id = $3))
     ORDER BY scope, scope_id FOR UPDATE`,
    [str(rec.period), str(rec.company_id), str(rec.site_id)],
   );
   await moveLedger(q, str(rec.period), {company: str(rec.company_id), global: '*', site: str(rec.site_id)}, `-${num(rec.estimate_micro)}`, '0');
   return {commit: true, value: true};
  }),

  async staleReservations(olderThan: Date, limit: number) {
   const res = await pool.query(
    `SELECT id::text AS id, estimate_micro FROM tzfd_ai_usage_receipts
     WHERE status = 'reserved' AND created_at < $1 ORDER BY created_at LIMIT $2`,
    [olderThan, Math.max(1, Math.min(1000, Math.trunc(limit)))],
   );
   return res.rows.map((x: Row) => ({receiptId: str(x.id), estimateMicro: num(x.estimate_micro)}));
  },

  async isPaused() {
   const res = await pool.query(`SELECT enabled FROM tzfd_ai_controls WHERE name = 'free_ai'`);
   return Boolean(res.rows[0] && res.rows[0].enabled === false);
  },

  async setPaused(paused: boolean, by: string) {
   await pool.query(
    `INSERT INTO tzfd_ai_controls (name, enabled, updated_by, updated_at) VALUES ('free_ai', $1, $2, now())
     ON CONFLICT (name) DO UPDATE SET enabled = EXCLUDED.enabled, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [!paused, by.slice(0, 120)],
   );
  },

  async ledger(period: string, companyId: string): Promise<LedgerRow[]> {
   const res = await inTenant(companyId, (db) => db.query(
    `SELECT scope, scope_id, company_id::text AS company_id, reserved_micro, spent_micro, requests
     FROM tzfd_ai_budget_ledger WHERE period = $1 AND company_id = $2::uuid ORDER BY scope, scope_id`,
    [period, companyId],
   ));
   return res.rows.map((x: Row) => ({
    scope: str(x.scope) as LedgerRow['scope'], scopeId: str(x.scope_id), companyId: x.company_id === null ? null : str(x.company_id),
    reservedMicro: num(x.reserved_micro), spentMicro: num(x.spent_micro), requests: num(x.requests),
   }));
  },
 };
}
