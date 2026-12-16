/**
 * Startup for the workforce runtime. Composes the runtime from the real stores, the loaded role catalogue and the
 * operator controls, registers it for the health route, and starts the scheduler that runs the nightly jobs.
 *
 * Fail closed:
 * - A missing catalogue, store or composition error leaves no active runtime. Health then reports not ready.
 * - AI model: on the production path the model draft settings are built from the server environment
 *   (model-draft-config.ts) with the AI feature access check as the authorize step (owner decisions 16 December 2026: the
 *   Assistant and Agent Teams are for paid-plan businesses only; free plans keep the low-token features). Missing or malformed settings, or no provider key, leave the model off. The
 *   process-wide runtime has no business scope, so it still refuses model runs; only a business-scoped runtime can
 *   start one, and every call asks the paid-plan check again.
 * - No company scope is set at startup. The process serves many companies, so identity is not ready and health
 *   stays not ready. Each company is swept for interrupted runs on its first call (compose.ts).
 * - Per-business runtimes (company-runtime.ts): each business gets its own runtime on first use, composed from the
 *   same stores, controls and model settings with that business's scope and its active roster agents (the Postgres
 *   roster on the production path). Only these can start a model run, and only for a paid-plan business. Nothing in
 *   the app starts one yet; the server runtime still has no handoff roster, so its handoffs are refused.
 * - No budget ledger or company policy is set, so the matching checks do not run.
 * - Reconciliation runs only when a reconcile function is passed in. The repo has no reconciliation engine yet.
 * - Retention runs as a dry run unless its dryRun option is exactly false.
 *
 * Logs carry status only: a readiness line, the scheduled job ids and one reason code. Errors are logged by code,
 * never by message, so no key or connection string reaches the log. No secret is read here.
 *
 * Dependencies are resolved lazily. The database and approval modules load only when a default is needed, so a
 * caller that passes every dependency loads neither.
 */
import { AiRuntimeError } from '../../services/ai-runtime/types.ts';
import type { ApprovalServiceLike } from '../../modules/approvals/approval-gate-adapter.ts';
import type { RoleCatalogue } from '../catalogue/loader.ts';
import { getActiveCatalogue } from '../catalogue/startup.ts';
import type { ReadStore, TenantReadBinding } from '../tools/read-handlers.ts';
import type { AvailabilityBinding } from '../tools/canonical-availability-read.ts';
import type { TenantPool } from '../../infrastructure/database/tenant-context.ts';
import { composeWorkforceRuntime, setActiveWorkforceRuntime, type ControlSource, type WorkforceRuntime, type WorkforceRuntimeDeps } from './compose.ts';
import { createCompanyRuntimeFactory, setActiveCompanyRuntimeFactory, type CompanyRosterSource, type CompanyRuntimeFactory } from './company-runtime.ts';
import { NIGHTLY_JOB_ID, scheduleReconciliation, type ReconcileFn } from './reconcile-schedule.ts';
import { redactForAudit } from './redact.ts';
import { RETENTION_JOB_ID, createPgRetentionStore, scheduleRetentionPruning, type RetentionStore } from './retention.ts';
import { createScheduler, type Scheduler } from './scheduler.ts';
import { StoreUnavailableError, type RunStore } from './store.ts';
import { createPgRunStore, type SqlExecutor, type SqlResult } from './pg-store.ts';
import { runtimeHealth } from './health.ts';
import { OVERDUE_SWEEP_JOB_ID, scheduleTenantOverdueSweep } from '../smart-tasks/overdue-sweep.ts';
import { buildModelDraft, describeModelDraftProblem, type ModelDraftConfig, type ModelDraftResult } from './model-draft-config.ts';
import { createPaidPlanEntitlement } from './paid-plan-entitlement.ts';
import type { TenantOverdueRunnerDeps } from '../smart-tasks/tenant-overdue-runner.ts';

export type StartupLogger = Pick<Console, 'log' | 'error'>;

/** Every field is optional. An absent field takes its default, described above. */
export interface WorkforceStartupDeps {
  catalogue?: RoleCatalogue;
  store?: RunStore;
  readStore?: ReadStore;
  approvalService?: ApprovalServiceLike;
  controls?: ControlSource;
  retentionStore?: RetentionStore & { listCompanyIds(): Promise<string[]> };
  /** No reconciliation engine exists in the repo, so none is scheduled unless this is given. */
  reconcile?: ReconcileFn;
  /** A dry run unless exactly false. */
  retentionDryRun?: boolean;
  /** Explicit trusted server configuration only. No default or inferred subscription entitlement. */
  overdueSweep?: {
    companyDb: SqlExecutor;
    pool: TenantPool;
    enabled: () => boolean;
    authorize: TenantOverdueRunnerDeps['authorize'];
  };
  /**
   * Model draft settings. Absent: built from the server environment on the production path (no injected run store),
   * otherwise none. Null: the model stays off.
   */
  modelDraft?: ModelDraftConfig | null;
  /**
   * Roster agents per business, for the per-business runtimes (company-runtime.ts). Absent: the Postgres roster on
   * the production path (no injected run store), otherwise none, and then no per-business runtimes are offered.
   */
  roster?: CompanyRosterSource;
  /** Server environment for the default model draft settings. Defaults to process.env. */
  env?: Record<string, string | undefined>;
  now?: () => Date;
  /** How often the scheduler is ticked. Defaults to one minute. */
  tickMs?: number;
  /** Set false to skip the timer. Tests then call scheduler ticks themselves. */
  startTimer?: boolean;
  logger?: StartupLogger;
}

export interface WorkforceStartupResult {
  /** The composed runtime, or null when startup failed closed. */
  runtime: WorkforceRuntime | null;
  /** One reason code when runtime is null, otherwise null. Never a message from a dependency. */
  reason: string | null;
  /** One runtime per business, composed on first use with that business's scope and roster. Null when not composed. */
  companies: CompanyRuntimeFactory | null;
  /** Ids of the jobs registered with the scheduler. */
  jobs: string[];
  /** The scheduler, or null when no job could be scheduled. */
  scheduler: Scheduler | null;
  /** Stops the scheduler timer. Safe to call more than once. */
  stop(): void;
}

const DEFAULT_TICK_MS = 60_000;
const RETRY = { baseMs: 60_000, maxMs: 60 * 60_000, maxAttempts: 5 } as const;

/** A read store whose every method refuses. Read tools then fail closed until a real read store is passed in. */
export function createUnavailableReadStore(): ReadStore {
  const refuse = async (): Promise<never> => {
    throw new StoreUnavailableError('Read store is not configured.');
  };
  return {
    listBookings: refuse,
    getBooking: refuse,
    listInvoices: refuse,
    getInvoice: refuse,
    listPayments: refuse,
  };
}

/** Error text for logs: the code when there is one, otherwise a fixed phrase. No message is logged. */
function reasonOf(err: unknown, fallback: string): string {
  if (err instanceof AiRuntimeError) return err.code;
  if (err instanceof StoreUnavailableError) return 'store_unavailable';
  return fallback;
}

/** The database-backed store and retention store, over the app pool. Throws when the database module cannot load. */
async function pgStores(): Promise<{ store: RunStore; retentionStore: RetentionStore & { listCompanyIds(): Promise<string[]> } }> {
  const { pool } = await import('../../db.ts');
  const executor: SqlExecutor = {
    query: async (text, values) => (await pool.query(text, [...values])) as unknown as SqlResult,
  };
  return { store: createPgRunStore(executor), retentionStore: createPgRetentionStore(executor) };
}

/**
 * The production read store: invoice, payment and booking reads on the canonical records, tenant-pinned per call
 * over the app pool. Falls back to the unavailable store when the database module cannot load, so read tools fail
 * closed.
 */
async function readStoreDefault(): Promise<ReadStore> {
  const unavailable = createUnavailableReadStore();
  try {
    const { pool } = await import('../../db.ts');
    const { createCanonicalFinanceReadStore } = await import('../tools/canonical-finance-read-store.ts');
    const { createCanonicalBookingReads } = await import('../tools/canonical-booking-read-store.ts');
    const tenantPool = pool as unknown as TenantPool;
    return createCanonicalFinanceReadStore({ pool: tenantPool, bookings: createCanonicalBookingReads({ pool: tenantPool }) });
  } catch {
    return unavailable;
  }
}

/**
 * The production binding for handler-group reads (groups 00 to 04): each call runs in its own withTenant transaction
 * on the restricted desk_app role over the app pool. Undefined when the database module cannot load, so those reads
 * keep refusing.
 */
async function tenantReadsDefault(): Promise<TenantReadBinding | undefined> {
  try {
    const { pool } = await import('../../db.ts');
    const { withTenant } = await import('../../infrastructure/database/tenant-context.ts');
    const tenantPool = pool as unknown as TenantPool;
    return {
      run: (companyId, work) =>
        withTenant(
          tenantPool,
          companyId,
          (client) =>
            work({
              async query(text, values) {
                const result = await client.query<Record<string, unknown>>(text, [...values]);
                // Reads only: the row count is the number of rows returned.
                return { rows: result.rows, rowCount: result.rows.length };
              },
            }),
          { appRole: 'desk_app' },
        ),
    };
  } catch {
    return undefined;
  }
}

/** The production binding for availability.read (tools/tenant-availability-binding.ts). Undefined when a module cannot load, so the group 00 read stays. */
async function availabilityReadsDefault(): Promise<AvailabilityBinding | undefined> {
  try {
    const { pool } = await import('../../db.ts');
    const { createTenantAvailabilityBinding } = await import('../tools/tenant-availability-binding.ts');
    return createTenantAvailabilityBinding({ pool: pool as unknown as TenantPool });
  } catch {
    return undefined;
  }
}

/**
 * The production model draft settings: strict environment settings, the provider key, and the paid-plan check over
 * the app pool (subscriptions are kept per user, so the check reads through the business's owner). Null when the
 * database module cannot load.
 */
async function modelDraftDefault(env: Record<string, string | undefined>): Promise<ModelDraftResult | null> {
  try {
    const { pool } = await import('../../db.ts');
    const entitlement = createPaidPlanEntitlement({
      db: { query: async (text, values) => (await pool.query(text, [...values])) as unknown as { rows: Array<Record<string, unknown>> } },
    });
    return buildModelDraft(env, { pool: pool as unknown as TenantPool, entitlement, redact: (_companyId, text) => redactForAudit(text) });
  } catch {
    return null;
  }
}

/** The Postgres roster over the app pool, read by the per-business runtimes. Undefined when the database cannot load. */
async function rosterDefault(catalogue: RoleCatalogue): Promise<CompanyRosterSource | undefined> {
  try {
    const { pool } = await import('../../db.ts');
    const { createPgRoster } = await import('../pg-roster.ts');
    const executor: SqlExecutor = {
      query: async (text, values) => (await pool.query(text, [...values])) as unknown as SqlResult,
    };
    return createPgRoster({ db: executor, catalogue });
  } catch {
    return undefined;
  }
}

async function approvalDefault(): Promise<ApprovalServiceLike> {
  const approvals = await import('../../modules/approvals/index.ts');
  return new approvals.ApprovalService({ tenant: approvals.poolTenantRunner, redact: approvals.defaultRedact });
}

async function controlsDefault(): Promise<ControlSource> {
  const admin = await import('./workforce-admin-routes.ts');
  const holder = admin.workforceControls;
  return {
    state: () => holder.state,
    replace: (next) => {
      holder.state = next;
    },
  };
}

/**
 * Composes the runtime and starts the scheduler. Never throws: every failure is returned as a reason, and no
 * runtime is registered for the health route then.
 */
export async function startWorkforceRuntime(deps: WorkforceStartupDeps = {}): Promise<WorkforceStartupResult> {
  const logger: StartupLogger = deps.logger ?? console;
  const now = deps.now ?? (() => new Date());
  const jobs: string[] = [];
  let scheduler: Scheduler | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;
  const stop = (): void => {
    stopped = true;
    if (timer !== null) clearInterval(timer);
    timer = null;
  };

  let reason: string | null = null;
  let runtime: WorkforceRuntime | null = null;
  let companies: CompanyRuntimeFactory | null = null;
  let modelLine = 'AI model NOT CONFIGURED: model runs cannot start';

  try {
    // Resolve the stores. A default that cannot load leaves the run store unset, which fails closed below.
    let store = deps.store;
    let retentionStore = deps.retentionStore;
    if (store === undefined || retentionStore === undefined) {
      try {
        const pg = await pgStores();
        store = store ?? pg.store;
        retentionStore = retentionStore ?? pg.retentionStore;
      } catch {
        if (store === undefined) reason = 'store_unavailable';
      }
    }

    const catalogue = deps.catalogue ?? getActiveCatalogue();
    if (reason === null && catalogue === undefined) reason = 'catalogue_unavailable';

    // Scheduler and nightly jobs. Retention does not need the runtime, so it is scheduled even when composition fails.
    const sched = createScheduler({ now: () => now().getTime(), retry: RETRY });
    scheduler = sched;
    if (retentionStore !== undefined) {
      const retention = retentionStore;
      scheduleRetentionPruning({
        schedule: sched.schedule,
        store: retention,
        listCompanyIds: () => retention.listCompanyIds(),
        now,
        dryRun: deps.retentionDryRun,
      });
      jobs.push(RETENTION_JOB_ID);
    }
    const reconciler =
      deps.reconcile === undefined
        ? null
        : scheduleReconciliation({ schedule: sched.schedule, reconcile: deps.reconcile, now: () => now().getTime() });
    if (reconciler !== null) jobs.push(NIGHTLY_JOB_ID);

    if (reason === null && catalogue !== undefined && store !== undefined) {
      const approvalService = deps.approvalService ?? (await approvalDefault());
      const controls = deps.controls ?? (await controlsDefault());
      let modelDraft: ModelDraftConfig | undefined;
      if (deps.modelDraft !== undefined) {
        modelDraft = deps.modelDraft ?? undefined;
        if (modelDraft !== undefined) modelLine = 'AI model settings found: Assistant and Agent Teams AI is for paid-plan businesses only';
      } else if (deps.store === undefined) {
        const built = await modelDraftDefault(deps.env ?? process.env);
        if (built === null) modelLine = 'AI model NOT CONFIGURED (model_settings_unavailable)';
        else if (built.ok === false) modelLine = `AI model NOT CONFIGURED: ${describeModelDraftProblem(built.problem)}`;
        else {
          modelDraft = built.draft;
          modelLine = 'AI model settings found: Assistant and Agent Teams AI is for paid-plan businesses only';
        }
      }
      const composeDeps: WorkforceRuntimeDeps = {
        store,
        catalogue,
        approvalService,
        // Only the production path (no injected run store) gets database reads; injected stores keep reads unavailable.
        readStore: deps.readStore ?? (deps.store === undefined ? await readStoreDefault() : createUnavailableReadStore()),
        // Handler-group reads get a tenant-pinned executor on the production path only, as above.
        tenantReads: deps.store === undefined ? await tenantReadsDefault() : undefined,
        // Canonical availability owns its own tenant transaction.
        availabilityReads: deps.store === undefined ? await availabilityReadsDefault() : undefined,
        redact: redactForAudit,
        controls,
        now,
        onRunFinished: reconciler === null ? undefined : (companyId, runId) => reconciler.runAfterRun(companyId, runId),
        ...(modelDraft !== undefined ? { modelDraft } : {}),
      };
      runtime = composeWorkforceRuntime(composeDeps);
      // One runtime per business, sharing the server's stores, controls and model settings. Only these can start a
      // model run: each has that business's scope and roster. The server runtime above serves no business.
      const roster = deps.roster ?? (deps.store === undefined ? await rosterDefault(catalogue) : undefined);
      if (roster !== undefined) {
        companies = createCompanyRuntimeFactory({
          compose: (companyScope, rosterStore) => composeWorkforceRuntime({ ...composeDeps, companyScope, rosterStore }),
          roster,
        });
      }
    }
  } catch (err) {
    reason = reasonOf(err, 'compose_failed');
    runtime = null;
    companies = null;
  }

  // Use the one existing scheduler and timer. Do not start automation on an
  // uncomposed runtime or invent entitlement when the trusted policy is absent.
  if (runtime !== null && scheduler !== null && deps.overdueSweep !== undefined) {
    try {
      const config = deps.overdueSweep;
      if (!config || typeof config.enabled !== 'function' || typeof config.authorize !== 'function' ||
          typeof config.companyDb?.query !== 'function' || typeof config.pool?.connect !== 'function') {
        throw Error('overdue_sweep_config_invalid');
      }
      scheduleTenantOverdueSweep({
        schedule: scheduler.schedule,
        companyDb: config.companyDb,
        enabled: () => !stopped && config.enabled() === true,
        deps: {
          pool: config.pool,
          now: () => now().getTime(),
          authorize: config.authorize,
        },
        report: result => logger.log(`[workforce] overdue sweep ${JSON.stringify(result)}`),
      });
      jobs.push(OVERDUE_SWEEP_JOB_ID);
    } catch {
      // Optional automation failure cannot disable unrelated reactive work.
      logger.error('[workforce] overdue_sweep_not_configured');
    }
  }

  setActiveWorkforceRuntime(runtime);
  setActiveCompanyRuntimeFactory(runtime === null ? null : companies);

  if (jobs.length > 0 && scheduler !== null && deps.startTimer !== false) {
    const tick = scheduler;
    timer = setInterval(() => {
      tick.tick().catch(() => undefined);
    }, deps.tickMs ?? DEFAULT_TICK_MS);
    timer.unref?.();
  }

  const health = runtimeHealth(runtime);
  if (runtime !== null) {
    logger.log(`[workforce] runtime composed; health ${health.status.toUpperCase()}`);
  } else {
    logger.error(`[workforce] runtime not composed (${reason ?? 'unknown'}); health NOT_READY`);
  }
  logger.log(`[workforce] ${modelLine}`);
  logger.log(`[workforce] per-business runtimes: ${runtime !== null && companies !== null ? 'ready' : 'not available'}`);
  logger.log(`[workforce] scheduled jobs: ${jobs.length > 0 ? jobs.join(', ') : 'none'}`);

  return { runtime, reason: runtime === null ? reason : null, companies: runtime === null ? null : companies, jobs, scheduler, stop };
}
