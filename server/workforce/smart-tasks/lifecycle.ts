/**
 * Lifecycle (#613). A task definition moves draft -> active <-> paused, and any of those -> cancelled.
 * Each run moves running -> awaiting_approval -> running, and ends completed, failed or cancelled.
 */
import type { RunState, TaskState } from './types.ts';

const TASK_TRANSITIONS: Readonly<Record<TaskState, readonly TaskState[]>> = {
  draft: ['active', 'cancelled'],
  active: ['paused', 'cancelled'],
  paused: ['active', 'cancelled'],
  cancelled: [],
};

const RUN_TRANSITIONS: Readonly<Record<RunState, readonly RunState[]>> = {
  running: ['awaiting_approval', 'completed', 'failed', 'cancelled'],
  awaiting_approval: ['running', 'failed', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canMoveTask(from: TaskState, to: TaskState): boolean {
  return TASK_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canMoveRun(from: RunState, to: RunState): boolean {
  return RUN_TRANSITIONS[from]?.includes(to) ?? false;
}

export function moveTask<T extends { state: TaskState }>(task: T, to: TaskState): { ok: true; task: T } | { ok: false; reason: string } {
  if (!canMoveTask(task.state, to)) return { ok: false, reason: `cannot move a ${task.state} task to ${to}` };
  return { ok: true, task: { ...task, state: to } };
}
