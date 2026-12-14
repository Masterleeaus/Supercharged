/**
 * Smart Tasks (#613): predictable automations that run on a schedule, an event, a threshold, a webhook or by hand.
 * A Smart Task is not a running agent. Its steps are fixed, deterministic checks and actions run first, and an AI step
 * is called only when its own condition says the task needs interpretation, classification, extraction or drafting.
 *
 * Pure types. Plain-language guide: docs/SMART_TASKS.md.
 */

/** The five functional Agent Teams (#489). A Smart Task belongs to one, for ownership, handoffs and reporting. */
export const SMART_TASK_TEAMS = ['sales', 'customer-service', 'growth', 'operations', 'finance-admin'] as const;
export type SmartTaskTeam = (typeof SMART_TASK_TEAMS)[number];

/** A task definition's state. Only an active task can start a run. */
export const TASK_STATES = ['draft', 'active', 'paused', 'cancelled'] as const;
export type TaskState = (typeof TASK_STATES)[number];

/** One run's state. awaiting_approval holds the run at a step that needs a person's approval. */
export const RUN_STATES = ['running', 'awaiting_approval', 'completed', 'failed', 'cancelled'] as const;
export type RunState = (typeof RUN_STATES)[number];

export type Trigger =
  | { type: 'schedule'; every: string; at?: string }
  | { type: 'event'; event: string }
  | { type: 'threshold'; metric: string; op: 'gt' | 'gte' | 'lt' | 'lte'; value: number; every: string }
  | { type: 'webhook'; hookId: string }
  | { type: 'manual' };
export type TriggerKind = Trigger['type'];

export const COMPARE_OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in', 'exists', 'missing'] as const;
export type CompareOp = (typeof COMPARE_OPS)[number];
export type Scalar = string | number | boolean;

/**
 * A check on the run's facts. `field` is a dotted path into the trigger's facts (`booking.status`) or into an earlier
 * step's output (`steps.metrics.overdueCount`).
 */
export interface Condition {
  field: string;
  op: CompareOp;
  value?: Scalar | readonly Scalar[];
}

/** Where an action's input value comes from. */
export type ValueRef = { fact: string } | { literal: Scalar };

export interface ActionStep {
  id: string;
  kind: 'action';
  action: string;
  input?: Readonly<Record<string, ValueRef>>;
  /** Skip this step unless every condition holds. */
  when?: readonly Condition[];
}

export type AiOutputType = 'string' | 'number' | 'boolean' | { enum: readonly string[] };

export interface AiStep {
  id: string;
  kind: 'ai';
  purpose: 'classify' | 'extract' | 'summarise' | 'draft';
  /** One plain sentence on what the model should do. No prompts with data in them. */
  instruction: string;
  /** The only fact paths the model sees. Nothing else from the trigger is sent. */
  inputs: readonly string[];
  /** The exact fields the model must return. Anything else is refused. */
  output: Readonly<Record<string, AiOutputType>>;
  maxTokens: number;
  /** Call the model only when every condition holds; otherwise the step is skipped with no call. */
  when?: readonly Condition[];
  /** What happens when the budget is spent or the answer does not fit `output`. */
  fallback: 'skip' | 'escalate';
}

export interface StopStep {
  id: string;
  kind: 'stop_if';
  when: readonly Condition[];
  outcome: 'completed' | 'cancelled';
}

export type Step = ActionStep | AiStep | StopStep;

export interface SmartTaskDefinition {
  id: string;
  version: string;
  name: string;
  objective: string;
  team: SmartTaskTeam;
  trigger: Trigger;
  /** All must hold for the run to do anything. Checked before any step, so a no-op run costs nothing. */
  conditions?: readonly Condition[];
  steps: readonly Step[];
  /** A run that takes longer is stopped and escalated. */
  timeoutMs: number;
  /** Attempts for an action that fails with a retryable error, including the first. */
  maxAttempts: number;
  /** Raised when a run fails, times out or an AI step falls back to a person. */
  escalation: { action: 'staff_tasks.create' | 'escalations.create' };
}

/** A definition switched on for one company. companyId comes from the verified session, never from the task's input. */
export interface SmartTask extends SmartTaskDefinition {
  companyId: string;
  ownerUserId: string;
  state: TaskState;
  templateId?: string;
}

export type ActionRisk = 'read' | 'write' | 'approval';

export interface ActionSpec {
  risk: ActionRisk;
  /**
   * The Supercharged module whose records the action reads or changes (#615). The action goes through that module's
   * API; a Smart Task never writes another module's tables. Until a donor's move is accepted, the donor app
   * (Sorted, Scheduled or Skilled) stays the authority behind its module.
   */
  owner: 'platform' | 'business-management' | 'scheduling' | 'workforce-capability';
  description: string;
}

/** Facts from the trigger: structured fields only. */
export type Facts = Readonly<Record<string, unknown>>;
