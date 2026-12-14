/**
 * Durable deterministic execution entry point (#613). Uses the existing runner,
 * definition store and checkpoint store. A fresh authorized trigger is required;
 * duplicates never replay, and uncertain writes are left for reconciliation.
 *
 * Caller must supply tenant-pinned stores whose writes commit before returning,
 * canonical facts, and live authorization (including domain-level permissions).
 * No outer transaction may span the runner and external effects. Not mounted yet.
 */
import { actionSpec } from './actions.ts';
import { durableRunKey, type Checkpoint, type CheckpointCommand, type DurableClaims } from './durable-claims.ts';
import type { createDefinitionStore, DefinitionHead } from './definition-store.ts';
import { runSmartTask, type ActionPort, type RunResult, type TriggerInput } from './runner.ts';
import type { SmartTask } from './types.ts';

export interface DurableRunnerDeps {
  definitions: Pick<ReturnType<typeof createDefinitionStore>, 'current'>;
  claims: DurableClaims;
  actions: ActionPort;
  now: () => number;
  /** Must consult current trusted actor/role, consent, entitlement and action policy. */
  authorize(input: { companyId: string; taskId: string; ownerUserId: string; action?: string }): Promise<boolean>;
}
function sameHead(a: DefinitionHead, b: DefinitionHead): boolean {
  return a.companyId === b.companyId && a.taskId === b.taskId && a.currentVersion === b.currentVersion &&
    a.ownerUserId === b.ownerUserId && a.revision === b.revision && b.state === 'active';
}
/** Executes deterministic, non-approval steps only until the durable evidence/model ports are wired. */
export async function runDurableSmartTask(companyId: string, taskId: string, trigger: TriggerInput, deps: DurableRunnerDeps): Promise<RunResult> {
  const current = await deps.definitions.current(companyId, taskId);
  if (!current || current.head.companyId !== companyId || current.head.taskId !== taskId ||
      current.head.state !== 'active' || current.definition.id !== taskId ||
      current.definition.version !== current.head.currentVersion) throw new Error('durable_task_not_active');
  const { head, definition } = current;
  const task: SmartTask = { ...structuredClone(definition), companyId, ownerUserId: head.ownerUserId, state: 'active' };
  if (task.steps.some(step => step.kind === 'ai' || (step.kind === 'action' &&
      (!actionSpec(step.action) || actionSpec(step.action)?.risk === 'approval')))) {
    throw new Error('durable_task_capability_not_configured');
  }
  async function guard(action?: string) {
    const latest = await deps.definitions.current(companyId, taskId);
    if (!latest || !sameHead(head, latest.head)) throw new Error('durable_task_head_changed');
    if (await deps.authorize({ companyId, taskId, ownerUserId: head.ownerUserId, action }) !== true) {
      throw new Error('durable_task_authorization_denied');
    }
  }
  await guard();
  const identity = { companyId, taskId, taskVersion: task.version, kind: trigger.kind, ref: trigger.ref };
  const runKey = durableRunKey(identity);
  // Local cursor is only a copy of the last committed database CAS, never a fallback store.
  const cursor: { value: Checkpoint | null } = { value: null };
  function owned(row: Checkpoint): boolean {
    return row.companyId === companyId && row.key === runKey && row.taskId === taskId && row.taskVersion === task.version;
  }
  async function advance(command: CheckpointCommand): Promise<Checkpoint> {
    const row = cursor.value;
    if (!row) throw new Error('durable_checkpoint_missing');
    const next = await deps.claims.advance(companyId, runKey, row.revision, command);
    if (!next || !owned(next) || next.revision !== row.revision + 1) throw new Error('durable_checkpoint_conflict');
    cursor.value = next;
    return next;
  }
  try {
    const result = await runSmartTask(task, trigger, {
      now: deps.now,
      claims: { async claim(key) {
        if (key !== runKey || cursor.value !== null) throw new Error('durable_claim_identity_mismatch');
        const row = await deps.claims.claim(identity);
        if (!row) return false;
        if (!owned(row) || row.phase !== 'ready' || row.nextStep !== 0 || row.revision !== 1) {
          throw new Error('durable_claim_invalid');
        }
        cursor.value = row;
        return true;
      } },
      journal: {
        runKey,
        async beginStep(index) {
          await guard();
          if (cursor.value?.phase !== 'ready' || cursor.value.nextStep !== index) throw new Error('durable_cursor_mismatch');
          const next = await advance('begin_step');
          if (next.phase !== 'executing' || next.nextStep !== index) throw new Error('durable_checkpoint_invalid');
        },
        async completeStep(index) {
          if (cursor.value?.phase !== 'executing' || cursor.value.nextStep !== index) throw new Error('durable_cursor_mismatch');
          const next = await advance('step_done');
          if (next.phase !== 'ready' || next.nextStep !== index + 1) throw new Error('durable_checkpoint_invalid');
        },
      },
      actions: { async perform(request) {
        const row = cursor.value;
        if (!row || row.phase !== 'executing' || request.companyId !== companyId || request.taskId !== taskId ||
            request.runKey !== runKey || request.approved || !actionSpec(request.action) || actionSpec(request.action)?.risk === 'approval') {
          throw new Error('durable_action_scope_mismatch');
        }
        await guard(request.action);
        return deps.actions.perform(request);
      } },
    });
    if (!cursor.value) return result; // Refused before claim, or duplicate.
    if (result.receipt.outcome === 'failed') await advance('fail');
    else if (result.receipt.outcome === 'cancelled') await advance('cancel');
    else if (result.receipt.outcome === 'completed' || result.receipt.outcome === 'skipped') await advance('complete');
    else throw new Error('durable_unexpected_outcome');
    return result;
  } catch (error) {
    // Do not overwrite a competing/advanced revision or disguise a lost commit response.
    // If persistence fails here, the last durable checkpoint still prevents duplicate dispatch.
    if (cursor.value?.phase === 'executing') {
      try { await advance('mark_uncertain'); } catch { /* preserve original failure */ }
    }
    throw error;
  }
}
