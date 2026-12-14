/**
 * Smart Tasks (#613): event, schedule, threshold, webhook and manual automations that run deterministic steps first and
 * call AI only when a step needs it. Guide: docs/SMART_TASKS.md.
 */
export * from './types.ts';
export { SMART_TASK_ACTIONS, actionSpec } from './actions.ts';
export { checkCondition, checkAll, readPath } from './conditions.ts';
export { canMoveTask, canMoveRun, moveTask } from './lifecycle.ts';
export { validateSmartTask, parseEvery, parseAt, MIN_SCHEDULE_MINUTES, MAX_AI_STEPS } from './validate.ts';
export { createTriggerRegistry, firstRunAt, thresholdMet, runKey } from './triggers.ts';
export { runSmartTask, resumeSmartTask, createMemoryRunClaims, matchesOutput } from './runner.ts';
export type { ActionPort, AiPort, TokenBudget, RunClaims, RunnerDeps, TriggerInput, SmartTaskReceipt, PausedRun, RunResult } from './runner.ts';
export { SMART_TASK_TEMPLATES, getTemplate, instantiateTemplate } from './templates.ts';
