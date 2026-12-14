/**
 * Smart Task durable run identity and checkpoint port (#613).
 * Caller supplies a restricted, tenant-pinned SqlExecutor and verified company.
 * No second scheduler, no raw facts or model outputs, no automatic replay of an uncertain write.
 * The candidate migration must be registered and applied before production wiring.
 */
import { idempotencyKey } from '../runtime/idempotency.ts';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import type { TriggerKind } from './types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HASH = /^[0-9a-f]{64}$/;
const TASK = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const VERSION = /^\d+\.\d+\.\d+$/;
const TRIGGERS = ['manual', 'event', 'schedule', 'threshold', 'webhook'] as const;
const PHASES = ['ready', 'executing', 'awaiting_approval', 'completed', 'failed', 'cancelled', 'uncertain'] as const;
export type CheckpointPhase = typeof PHASES[number];
export interface RunIdentity {
  companyId: string;
  taskId: string;
  taskVersion: string;
  kind: TriggerKind;
  ref: string;
}
export interface Checkpoint {
  companyId: string;
  key: string;
  taskId: string;
  taskVersion: string;
  phase: CheckpointPhase;
  nextStep: number;
  revision: number;
}
export type CheckpointCommand = 'begin_step' | 'step_done' | 'await_approval' | 'approval_granted' | 'complete' | 'cancel' | 'fail' | 'mark_uncertain';
const TRANSITIONS: Record<CheckpointCommand, { from: readonly CheckpointPhase[]; to: CheckpointPhase; increment: number; needsStep: boolean }> = {
  begin_step: { from: ['ready'], to: 'executing', increment: 0, needsStep: true },
  step_done: { from: ['executing'], to: 'ready', increment: 1, needsStep: true },
  await_approval: { from: ['ready'], to: 'awaiting_approval', increment: 0, needsStep: true },
  approval_granted: { from: ['awaiting_approval'], to: 'ready', increment: 0, needsStep: true },
  complete: { from: ['ready'], to: 'completed', increment: 0, needsStep: false },
  cancel: { from: ['ready', 'awaiting_approval'], to: 'cancelled', increment: 0, needsStep: false },
  fail: { from: ['ready', 'executing'], to: 'failed', increment: 0, needsStep: false },
  mark_uncertain: { from: ['executing'], to: 'uncertain', increment: 0, needsStep: false },
};
function company(value: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new TypeError('canonical company UUID required');
  return value;
}
function key(value: string): string {
  if (typeof value !== 'string' || !HASH.test(value)) throw new TypeError('invalid durable run key');
  return value;
}
function validTask(id: unknown, version: unknown): boolean {
  return typeof id === 'string' && id.length <= 60 && TASK.test(id) &&
    typeof version === 'string' && version.length <= 64 && VERSION.test(version);
}
/** Tuple hashed with the existing shared idempotency primitive; no delimiters or raw event reference in storage. */
export function durableRunKey(identity: RunIdentity): string {
  company(identity.companyId);
  if (!validTask(identity.taskId, identity.taskVersion) || !TRIGGERS.includes(identity.kind) ||
      typeof identity.ref !== 'string' || !identity.ref.trim() || identity.ref.length > 200) {
    throw new TypeError('invalid Smart Task run identity');
  }
  return idempotencyKey({ companyId: identity.companyId, runId: identity.taskId, callIndex: 0,
    tool: 'smart-task.run.v1', params: { version: identity.taskVersion, kind: identity.kind, ref: identity.ref } });
}
const COLUMNS = 'company_id, run_key, task_id, task_version, phase, next_step, revision';
function decode(row: Record<string, unknown>, companyId: string, runKey: string): Checkpoint {
  const phase = row.phase as CheckpointPhase;
  if (row.company_id !== companyId || row.run_key !== runKey || !validTask(row.task_id, row.task_version) ||
      !PHASES.includes(phase) || typeof row.next_step !== 'number' || !Number.isInteger(row.next_step) ||
      row.next_step < 0 || row.next_step > 20 || typeof row.revision !== 'number' ||
      !Number.isSafeInteger(row.revision) || row.revision < 1) throw new Error('invalid persisted Smart Task checkpoint');
  return { companyId, key: runKey, taskId: String(row.task_id), taskVersion: String(row.task_version),
    phase, nextStep: row.next_step, revision: row.revision };
}
export interface DurableClaims {
  /** Null means already claimed. Database failures propagate; never fall back to memory. */
  claim(identity: RunIdentity): Promise<Checkpoint | null>;
  get(companyId: string, runKey: string): Promise<Checkpoint | null>;
  /** Null means stale revision or illegal transition. Approval and permission verified by the caller before transition. */
  advance(companyId: string, runKey: string, expectedRevision: number, command: CheckpointCommand): Promise<Checkpoint | null>;
}
export function createDurableClaims(db: SqlExecutor): DurableClaims {
  function read(rows: Record<string, unknown>[], companyId: string, runKey: string): Checkpoint | null {
    if (rows.length > 1) throw new Error('duplicate persisted Smart Task checkpoint');
    return rows[0] ? decode(rows[0], companyId, runKey) : null;
  }
  return {
    async claim(identity) {
      const runKey = durableRunKey(identity);
      const result = await db.query(
        'INSERT INTO public.smart_task_run_claims (company_id,run_key,task_id,task_version) VALUES ($1,$2,$3,$4) ON CONFLICT (company_id,run_key) DO NOTHING RETURNING ' + COLUMNS,
        [identity.companyId, runKey, identity.taskId, identity.taskVersion]);
      return read(result.rows, identity.companyId, runKey);
    },
    async get(companyId, runKey) {
      const result = await db.query('SELECT ' + COLUMNS + ' FROM public.smart_task_run_claims WHERE company_id=$1 AND run_key=$2',
        [company(companyId), key(runKey)]);
      return read(result.rows, companyId, runKey);
    },
    async advance(companyId, runKey, expectedRevision, command) {
      company(companyId); key(runKey);
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1 || expectedRevision >= 2147483647 ||
          !Object.hasOwn(TRANSITIONS, command)) throw new TypeError('invalid checkpoint transition');
      const transition = TRANSITIONS[command];
      const result = await db.query(
        'UPDATE public.smart_task_run_claims SET phase=$5,next_step=next_step+$6,revision=revision+1,updated_at=now() ' +
        'WHERE company_id=$1 AND run_key=$2 AND revision=$3 AND phase=ANY($4::text[]) AND (NOT $7::boolean OR next_step<20) RETURNING ' + COLUMNS,
        [companyId, runKey, expectedRevision, transition.from, transition.to, transition.increment, transition.needsStep]);
      return read(result.rows, companyId, runKey);
    },
  };
}
