/**
 * PostgreSQL bindings for the company controls and usage routes (#489).
 *
 *   createPgCompanyControlsStore  saved controls, one row per company in workforce_company_controls (0074)
 *   createPgUsageSource           today's and all-time usage from the model budget ledger (0057) and the run tables (0055)
 *   catalogueRoleSource           the active role catalogue as RoleSummary rows
 *   auditLogSink                  company control changes written through logAuditEvent
 *
 * Tenancy: the company always comes from the caller (the verified session, through the router).
 * - Controls and the model budget ledger have forced row security, so they are read and written only through
 *   inTenant, which runs the query as desk_app with app.company_id set to that company.
 * - workforce_runs and workforce_tool_calls have no row security; they are read through the owner pool with an
 *   explicit company_id filter on every query, the same way the run store reads them.
 *
 * Writes are compare-and-set on version: version 0 means nothing is saved yet (insert only if no row exists);
 * any other version updates only when the stored version still matches. A lost race returns version_conflict.
 */
import type { CompanyControls } from '../../modules/approvals/company-policy.ts';
import type {
  CompanyControlsStore,
  ControlsAuditEntry,
  ControlsAuditSink,
  RoleSummary,
  StoredControls,
  UsageSnapshot,
  UsageSource,
  WriteOutcome,
} from './company-controls-routes.ts';

export interface PgQuery {
  query(text: string, params?: unknown[]): Promise<{ rows: unknown[] }>;
}

/** Runs fn inside the tenant transaction for companyId (withTenant in production). */
export type InTenant = <T>(companyId: string, fn: (db: PgQuery) => Promise<T>) => Promise<T>;

const MICROS_PER_CENT = 10_000;

const SELECT_CONTROLS = 'SELECT version, controls FROM public.workforce_company_controls WHERE company_id = $1::uuid';
const INSERT_CONTROLS = `INSERT INTO public.workforce_company_controls (company_id, version, controls, updated_at)
VALUES ($1::uuid, 1, $2::jsonb, now())
ON CONFLICT (company_id) DO NOTHING
RETURNING version`;
const UPDATE_CONTROLS = `UPDATE public.workforce_company_controls
SET version = version + 1, controls = $2::jsonb, updated_at = now()
WHERE company_id = $1::uuid AND version = $3
RETURNING version`;

const SELECT_BUDGET_USAGE = `SELECT
 COALESCE(SUM(accounted_micros) FILTER (WHERE budget_day = $2::date), 0)::text AS micros_today,
 COALESCE(SUM(accounted_micros), 0)::text AS micros_total,
 COALESCE(SUM(accounted_tokens), 0)::text AS tokens_total
FROM public.workforce_model_budget WHERE company_id = $1::uuid`;
const SELECT_RUN_COUNTS = `SELECT
 COUNT(*) FILTER (WHERE created_at >= $2::timestamptz AND created_at < $3::timestamptz)::text AS runs_today,
 COUNT(*)::text AS runs_total
FROM workforce_runs WHERE company_id = $1::uuid`;
const SELECT_TOOL_CALLS = 'SELECT COUNT(*)::text AS tool_calls FROM workforce_tool_calls WHERE company_id = $1::uuid';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Reads a non-negative whole number from a database text or number value. Anything else reads as 0. */
function count(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 0;
  return Number.isSafeInteger(n) && n >= 0 ? n : Number.MAX_SAFE_INTEGER;
}

/** Micros (numeric text) to whole cents, rounded up so a part-cent is never shown as free. */
export function microsToCents(value: unknown): number {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return 0;
  const micros = BigInt(value);
  const cents = (micros + BigInt(MICROS_PER_CENT - 1)) / BigInt(MICROS_PER_CENT);
  return cents > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(cents);
}

function versionOf(rows: unknown[]): number | null {
  if (rows.length !== 1 || !isPlainObject(rows[0])) return null;
  const version = rows[0].version;
  return typeof version === 'number' && Number.isInteger(version) && version >= 1 ? version : null;
}

export function createPgCompanyControlsStore(inTenant: InTenant): CompanyControlsStore {
  return {
    async read(companyId): Promise<StoredControls | null> {
      return inTenant(companyId, async (db) => {
        const { rows } = await db.query(SELECT_CONTROLS, [companyId]);
        const version = versionOf(rows);
        if (version === null) return null;
        const controls = (rows[0] as Record<string, unknown>).controls;
        if (!isPlainObject(controls)) return null;
        return { version, controls: controls as unknown as CompanyControls };
      });
    },
    async write(companyId, controls, expectedVersion): Promise<WriteOutcome> {
      if (!Number.isInteger(expectedVersion) || expectedVersion < 0) return { ok: false, reason: 'version_conflict' };
      const body = JSON.stringify(controls);
      return inTenant(companyId, async (db) => {
        const { rows } = expectedVersion === 0
          ? await db.query(INSERT_CONTROLS, [companyId, body])
          : await db.query(UPDATE_CONTROLS, [companyId, body, expectedVersion]);
        const version = versionOf(rows);
        return version === null ? { ok: false, reason: 'version_conflict' } : { ok: true, version };
      });
    },
  };
}

/** UTC day bounds for the instant now, matching the budget ledger's UTC budget_day. */
export function utcDay(now: number): { day: string; start: string; end: string } {
  const date = new Date(now);
  const startMs = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const start = new Date(startMs);
  return { day: start.toISOString().slice(0, 10), start: start.toISOString(), end: new Date(startMs + 86_400_000).toISOString() };
}

export function createPgUsageSource(deps: { inTenant: InTenant; db: PgQuery }): UsageSource {
  return {
    async read(companyId, now): Promise<UsageSnapshot> {
      const { day, start, end } = utcDay(now);
      const [budget, runs, tools] = await Promise.all([
        deps.inTenant(companyId, async (db) => (await db.query(SELECT_BUDGET_USAGE, [companyId, day])).rows),
        deps.db.query(SELECT_RUN_COUNTS, [companyId, start, end]).then((r) => r.rows),
        deps.db.query(SELECT_TOOL_CALLS, [companyId]).then((r) => r.rows),
      ]);
      const b = isPlainObject(budget[0]) ? budget[0] : {};
      const r = isPlainObject(runs[0]) ? runs[0] : {};
      const t = isPlainObject(tools[0]) ? tools[0] : {};
      return {
        day,
        runsStarted: count(r.runs_today),
        spendCentsToday: microsToCents(b.micros_today),
        totals: {
          runs: count(r.runs_total),
          toolCalls: count(t.tool_calls),
          tokens: count(b.tokens_total),
          spendCents: microsToCents(b.micros_total),
        },
      };
    },
  };
}

interface CatalogueRole {
  id: string;
  name: string;
  autonomy: string;
}

/**
 * Role list from the active catalogue, read on every request so a reload is seen. Throws when no catalogue is
 * loaded, which the router turns into 503 (fail closed).
 */
export function catalogueRoleSource(getCatalogue: () => ReadonlyMap<string, CatalogueRole> | undefined): () => RoleSummary[] {
  return () => {
    const catalogue = getCatalogue();
    if (!catalogue) throw new Error('role catalogue not loaded');
    return [...catalogue.values()].map((role) => ({ id: role.id, name: role.name, autonomy: role.autonomy }));
  };
}

/** Audit sink over logAuditEvent (or any function with the same shape). */
export function auditLogSink(log: (entry: ControlsAuditEntry) => Promise<void> | void): ControlsAuditSink {
  return { record: (entry) => log(entry) };
}
