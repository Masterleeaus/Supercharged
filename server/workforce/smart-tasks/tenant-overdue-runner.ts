/**
 * Bind the canonical overdue-invoice template to native durable execution.
 * Only an internal scheduler with a verified due slot and entitlement policy
 * may call this entry point. No public trigger, model or external send.
 * Candidate migrations must be registered before production mounting.
 */
import { withTenant, type TenantPool } from '../../infrastructure/database/tenant-context.ts';
import type { SqlExecutor } from '../runtime/pg-store.ts';
import { overdueMinimum } from './overdue-configuration.ts';
import { createBusinessActionPort } from './business-actions.ts';
import { durableRunKey } from './durable-claims.ts';
import { runDurableSmartTask } from './durable-runner.ts';
import { createTenantRunnerPorts } from './tenant-runner-ports.ts';
import type { ActionRequest, RunResult } from './runner.ts';

const TASK = 'overdue-invoice-check';
const MAX_LATE_MS = 31 * 86_400_000;

export interface TenantOverdueRunnerDeps {
  pool: TenantPool;
  now: () => number;
  /** Trusted current entitlement/action policy, never task input or a client flag. */
  authorize(input: { companyId: string; ownerUserId: string; action?: string }): Promise<boolean>;
}

export interface OverdueActivation {
  version: string;
  headRevision: number;
}

export async function runTenantOverdueReview(companyId: string, slotRef: string, activation: OverdueActivation, deps: TenantOverdueRunnerDeps): Promise<RunResult> {
  if (typeof deps.authorize !== 'function' || typeof deps.now !== 'function') throw Error('overdue_runner_policy_required');
  if (!activation || typeof activation.version !== 'string' || !Number.isSafeInteger(activation.headRevision) || activation.headRevision < 1) {
    throw Error('overdue_runner_activation_mismatch');
  }
  const expected = { version: activation.version, headRevision: activation.headRevision };
  const started = deps.now();
  const due = typeof slotRef === 'string' && slotRef.startsWith('schedule:') ? Date.parse(slotRef.slice(9)) : NaN;
  if (!Number.isSafeInteger(started) || !Number.isFinite(due) || due > started ||
      started - due > MAX_LATE_MS || slotRef !== 'schedule:' + new Date(due).toISOString()) {
    throw Error('overdue_runner_invalid_slot');
  }
  const ports = createTenantRunnerPorts(deps.pool, companyId);
  const current = await ports.definitions.current(companyId, TASK);
  if (!current || current.head.state !== 'active' ||
      overdueMinimum(current.definition)===null) throw Error('overdue_runner_definition_not_supported');
  const minimumOverdueCount=overdueMinimum(current.definition);
  if(minimumOverdueCount===null)throw Error('overdue_runner_definition_not_supported');
  const head = current.head;
  if (head.currentVersion !== expected.version || head.revision !== expected.headRevision) throw Error('overdue_runner_activation_mismatch');
  const runKey = durableRunKey({companyId, taskId:TASK, taskVersion:head.currentVersion, kind:'schedule', ref:slotRef});
  const entitlement = async (action?: string) => {
    if (await deps.authorize({companyId,ownerUserId:head.ownerUserId,action}) !== true) {
      throw Error('overdue_runner_authorization_denied');
    }
  };
  // Hold the head and the membership/user locks inside the same transaction
  // as the canonical read/write, so pause, owner revocation or version changes
  // cannot race the actual effect. No outer transaction spans the runner.
  async function authorized<T>(action: string | undefined, request: ActionRequest | undefined,
      work: (db: SqlExecutor, actorId: string) => Promise<T>): Promise<T> {
    await entitlement(action);
    return withTenant(deps.pool, companyId, async client => {
      const db: SqlExecutor = {async query(sql,values) {
        return {rows:(await client.query<Record<string,unknown>>(sql,[...values])).rows,rowCount:null};
      }};
      const result = await db.query('SELECT current_version,owner_user_id,state,revision FROM public.smart_task_heads WHERE company_id=$1 AND task_id=$2 FOR SHARE',[companyId,TASK]);
      const locked = result.rows[0];
      if (result.rows.length !== 1 || locked.current_version !== head.currentVersion ||
          locked.owner_user_id !== head.ownerUserId || locked.state !== 'active' || locked.revision !== head.revision) {
        throw Error('overdue_runner_head_changed');
      }
      const role = await db.query('SELECT public.business_actor_role($1,$2) AS role',[companyId,head.ownerUserId]);
      if (role.rows.length !== 1 || !['owner','admin'].includes(String(role.rows[0].role))) throw Error('overdue_runner_authorization_denied');
      if (request) {
        const index = request.stepId === 'overdue' && request.action === 'invoices.overdue_summary' ? 0 :
          request.stepId === 'task' && request.action === 'staff_tasks.create' ? 2 : -1;
        if (index < 0 || request.companyId !== companyId || request.taskId !== TASK || request.runKey !== runKey ||
            request.idempotencyKey !== runKey + '#' + request.stepId || request.approved !== false) throw Error('overdue_runner_action_mismatch');
        const rows = (await db.query('SELECT phase,next_step,task_id,task_version FROM public.smart_task_run_claims WHERE company_id=$1 AND run_key=$2 FOR SHARE',[companyId,runKey])).rows;
        if (rows.length !== 1 || rows[0].phase !== 'executing' || rows[0].next_step !== index ||
            rows[0].task_id !== TASK || rows[0].task_version !== head.currentVersion) throw Error('overdue_runner_checkpoint_mismatch');
      }
      return work(db,head.ownerUserId);
    },{appRole:'desk_app'});
  }
  const actions = createBusinessActionPort({
    minimumOverdueCount,
    withAuthorizedRead: (request,read) => authorized(request.action,request,db=>read(db)),
    withAuthorizedWrite: (request,write) => authorized(request.action,request,write),
  });
  return runDurableSmartTask(companyId,TASK,{kind:'schedule',ref:slotRef,facts:{companyId}},{
    ...ports, actions, now:deps.now,
    async authorize(input) {
      if (input.companyId !== companyId || input.taskId !== TASK || input.ownerUserId !== head.ownerUserId) return false;
      return authorized(input.action,undefined,async()=>true);
    },
  });
}
