/**
 * Checks a Smart Task definition before it can be saved or switched on (#613). Collects every problem at once.
 */
import { BRIDGE_EVENTS } from '../../connectors/bridge/events.ts';
import { actionSpec } from './actions.ts';
import { FIELD_PATH_RE } from './conditions.ts';
import { definitionShapeError } from './definition-shape.ts';
import { COMPARE_OPS, SMART_TASK_TEAMS, type Condition, type SmartTaskDefinition } from './types.ts';

export interface ValidationIssue {
  path: string;
  message: string;
}

const ID_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const METRIC_RE = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;
/** Addresses, phone numbers, links and keys do not belong in a task's own text. */
const LITERAL_RE = /@|https?:|www\.|\d{6,}|sk-|token|password/i;
export const MIN_SCHEDULE_MINUTES = 15;
export const MAX_STEPS = 20;
export const MAX_AI_STEPS = 3;
export const MAX_AI_TOKENS = 4000;
export const MAX_TIMEOUT_MS = 24 * 3_600_000;

/** `15m`, `2h` or `1d` in minutes, or null. */
export function parseEvery(text: unknown): number | null {
  if (typeof text !== 'string') return null;
  const m = /^(\d{1,4})([mhd])$/.exec(text);
  if (!m) return null;
  const n = Number(m[1]);
  if (n <= 0) return null;
  return n * (m[2] === 'm' ? 1 : m[2] === 'h' ? 60 : 1440);
}

/** `HH:MM` in minutes after midnight, or null. */
export function parseAt(text: unknown): number | null {
  if (typeof text !== 'string') return null;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function text(v: unknown, min: number, max: number): boolean {
  return typeof v === 'string' && v.trim().length >= min && v.length <= max;
}

export function validateSmartTask(input: unknown): { ok: boolean; errors: ValidationIssue[] } {
  const shapeError = definitionShapeError(input);
  if (shapeError) return { ok: false, errors: [shapeError] };
  const errors: ValidationIssue[] = [];
  const err = (path: string, message: string) => errors.push({ path, message });
  if (!isPlainObject(input)) return { ok: false, errors: [{ path: '', message: 'a Smart Task must be an object' }] };
  const t = input as Partial<SmartTaskDefinition> & Record<string, unknown>;

  if (typeof t.id !== 'string' || !ID_RE.test(t.id) || t.id.length > 60) err('id', 'use lowercase letters, digits and single hyphens, up to 60 characters');
  if (typeof t.version !== 'string' || !SEMVER_RE.test(t.version)) err('version', 'use a version like 1.0.0');
  if (!text(t.name, 3, 80)) err('name', 'must be 3 to 80 characters');
  if (!text(t.objective, 10, 300)) err('objective', 'must be 10 to 300 characters');
  else if (LITERAL_RE.test(t.objective as string)) err('objective', 'must not hold an address, number, link or key');
  if (!(SMART_TASK_TEAMS as readonly string[]).includes(t.team as string)) err('team', `must be one of ${SMART_TASK_TEAMS.join(', ')}`);
  if (typeof t.timeoutMs !== 'number' || !Number.isInteger(t.timeoutMs) || t.timeoutMs < 1000 || t.timeoutMs > MAX_TIMEOUT_MS) {
    err('timeoutMs', 'must be a whole number of milliseconds from 1 second to 24 hours');
  }
  if (typeof t.maxAttempts !== 'number' || !Number.isInteger(t.maxAttempts) || t.maxAttempts < 1 || t.maxAttempts > 5) {
    err('maxAttempts', 'must be 1 to 5');
  }
  if (!isPlainObject(t.escalation) || !['staff_tasks.create', 'escalations.create'].includes(t.escalation.action as string)) {
    err('escalation.action', 'must be staff_tasks.create or escalations.create');
  }

  validateTrigger(t.trigger, err);

  const stepIds = new Set<string>();
  const checkConditions = (list: unknown, path: string, required: boolean) => {
    if (list === undefined && !required) return;
    if (!Array.isArray(list) || (required && list.length === 0) || list.length > 10) {
      err(path, required ? 'needs 1 to 10 conditions' : 'may hold up to 10 conditions');
      return;
    }
    list.forEach((c, i) => validateCondition(c, `${path}[${i}]`, stepIds, err));
  };
  checkConditions(t.conditions, 'conditions', false);

  if (!Array.isArray(t.steps) || t.steps.length === 0 || t.steps.length > MAX_STEPS) {
    err('steps', `needs 1 to ${MAX_STEPS} steps`);
  } else {
    let aiSteps = 0;
    t.steps.forEach((raw, i) => {
      const path = `steps[${i}]`;
      if (!isPlainObject(raw)) return err(path, 'must be an object');
      const s = raw as Record<string, unknown>;
      if (typeof s.id !== 'string' || !ID_RE.test(s.id) || s.id.length > 40) err(`${path}.id`, 'use lowercase letters, digits and single hyphens');
      else if (['escalation', 'constructor', 'prototype'].includes(s.id)) err(`${path}.id`, 'reserved step id');
      else if (stepIds.has(s.id)) err(`${path}.id`, `step id "${s.id}" is used twice`);
      if (s.kind === 'action') {
        const spec = actionSpec(s.action as string);
        if (!spec) err(`${path}.action`, `"${String(s.action)}" is not an allowed Smart Task action`);
        if (s.input !== undefined) {
          if (!isPlainObject(s.input) || Object.keys(s.input).length > 20) err(`${path}.input`, 'must be an object of up to 20 values');
          else {
            for (const [key, ref] of Object.entries(s.input)) {
              const p = `${path}.input.${key}`;
              if (!/^[a-z][a-zA-Z0-9]*$/.test(key)) err(p, 'input names use camelCase letters and digits');
              if (!isPlainObject(ref) || Object.keys(ref).length !== 1) err(p, 'must be exactly one of { fact } or { literal }');
              else if ('fact' in ref) validateFieldRef(ref.fact, p, stepIds, err);
              else if ('literal' in ref) {
                const v = ref.literal;
                if (!['string', 'number', 'boolean'].includes(typeof v)) err(p, 'a literal must be text, a number or true/false');
                else if (typeof v === 'string' && (v.length > 200 || LITERAL_RE.test(v))) err(p, 'a literal must be short and hold no address, number, link or key');
              } else err(p, 'must be { fact } or { literal }');
            }
          }
        }
        checkConditions(s.when, `${path}.when`, false);
      } else if (s.kind === 'ai') {
        aiSteps += 1;
        if (!['classify', 'extract', 'summarise', 'draft'].includes(s.purpose as string)) err(`${path}.purpose`, 'must be classify, extract, summarise or draft');
        if (!text(s.instruction, 10, 300) || LITERAL_RE.test(String(s.instruction))) err(`${path}.instruction`, 'one plain sentence of 10 to 300 characters, with no address, number, link or key');
        if (!Array.isArray(s.inputs) || s.inputs.length === 0 || s.inputs.length > 10) err(`${path}.inputs`, 'name 1 to 10 fact paths');
        else s.inputs.forEach((f, j) => validateFieldRef(f, `${path}.inputs[${j}]`, stepIds, err));
        if (!isPlainObject(s.output) || Object.keys(s.output).length === 0 || Object.keys(s.output).length > 10) err(`${path}.output`, 'name 1 to 10 output fields');
        else {
          for (const [key, type] of Object.entries(s.output)) {
            const okType = type === 'string' || type === 'number' || type === 'boolean'
              || (isPlainObject(type) && Array.isArray(type.enum) && type.enum.length > 0 && type.enum.length <= 20 && type.enum.every((e) => typeof e === 'string'));
            if (!/^[a-z][a-zA-Z0-9]*$/.test(key) || !okType) err(`${path}.output.${key}`, 'must be string, number, boolean or { enum: [...] }');
          }
        }
        if (typeof s.maxTokens !== 'number' || !Number.isInteger(s.maxTokens) || s.maxTokens < 1 || s.maxTokens > MAX_AI_TOKENS) err(`${path}.maxTokens`, `must be 1 to ${MAX_AI_TOKENS}`);
        if (s.fallback !== 'skip' && s.fallback !== 'escalate') err(`${path}.fallback`, 'must be skip or escalate');
        checkConditions(s.when, `${path}.when`, false);
      } else if (s.kind === 'stop_if') {
        checkConditions(s.when, `${path}.when`, true);
        if (s.outcome !== 'completed' && s.outcome !== 'cancelled') err(`${path}.outcome`, 'must be completed or cancelled');
      } else {
        err(`${path}.kind`, 'must be action, ai or stop_if');
      }
      if (typeof s.id === 'string') stepIds.add(s.id);
    });
    if (aiSteps > MAX_AI_STEPS) err('steps', `at most ${MAX_AI_STEPS} AI steps, so a task stays cheap to run`);
  }

  const known = new Set(['id', 'version', 'name', 'objective', 'team', 'trigger', 'conditions', 'steps', 'timeoutMs', 'maxAttempts', 'escalation', 'companyId', 'ownerUserId', 'state', 'templateId']);
  for (const key of Object.keys(t)) if (!known.has(key)) err(key, `unknown field "${key}"`);
  return { ok: errors.length === 0, errors };
}

function validateTrigger(trigger: unknown, err: (p: string, m: string) => void): void {
  if (!isPlainObject(trigger)) return err('trigger', 'is required');
  const every = (path: string) => {
    const minutes = parseEvery(trigger.every);
    if (minutes === null || minutes < MIN_SCHEDULE_MINUTES) err(path, `use 15m, 2h or 1d, no faster than every ${MIN_SCHEDULE_MINUTES} minutes`);
    return minutes;
  };
  switch (trigger.type) {
    case 'schedule': {
      const minutes = every('trigger.every');
      if (trigger.at !== undefined) {
        if (parseAt(trigger.at) === null) err('trigger.at', 'use 24-hour local time like 09:00');
        else if (minutes !== null && minutes % 1440 !== 0) err('trigger.at', 'a time of day only works with whole days');
      }
      return;
    }
    case 'event':
      if (!(BRIDGE_EVENTS as readonly string[]).includes(trigger.event as string)) err('trigger.event', `must be one of ${BRIDGE_EVENTS.join(', ')}`);
      return;
    case 'threshold':
      if (typeof trigger.metric !== 'string' || !METRIC_RE.test(trigger.metric)) err('trigger.metric', 'use a metric name like stock.on_hand');
      if (!['gt', 'gte', 'lt', 'lte'].includes(trigger.op as string)) err('trigger.op', 'must be gt, gte, lt or lte');
      if (typeof trigger.value !== 'number' || !Number.isFinite(trigger.value)) err('trigger.value', 'must be a number');
      every('trigger.every');
      return;
    case 'webhook':
      if (typeof trigger.hookId !== 'string' || !ID_RE.test(trigger.hookId)) err('trigger.hookId', 'use lowercase letters, digits and single hyphens');
      return;
    case 'manual':
      return;
    default:
      err('trigger.type', 'must be schedule, event, threshold, webhook or manual');
  }
}

/** A fact path, or `steps.<earlier-step>.<field>`. */
function validateFieldRef(field: unknown, path: string, earlierSteps: ReadonlySet<string>, err: (p: string, m: string) => void): void {
  if (typeof field !== 'string' || !FIELD_PATH_RE.test(field)) return err(path, 'use a dotted field path like booking.status');
  if (field.split('.').some((segment) => ['__proto__', 'prototype', 'constructor'].includes(segment))) return err(path, 'use a safe dotted field path');
  if (field.split('.').includes('companyId')) return err(path, 'the company comes from the session, never from facts');
  if (field.startsWith('steps.')) {
    const stepId = field.split('.')[1];
    if (!earlierSteps.has(stepId)) err(path, `refers to step "${stepId}", which does not come earlier`);
  }
}

function validateCondition(raw: unknown, path: string, earlierSteps: ReadonlySet<string>, err: (p: string, m: string) => void): void {
  if (!isPlainObject(raw)) return err(path, 'must be an object');
  const c = raw as Partial<Condition>;
  validateFieldRef(c.field, `${path}.field`, earlierSteps, err);
  if (!(COMPARE_OPS as readonly string[]).includes(c.op as string)) return err(`${path}.op`, `must be one of ${COMPARE_OPS.join(', ')}`);
  if (c.op === 'exists' || c.op === 'missing') {
    if (c.value !== undefined) err(`${path}.value`, `${c.op} takes no value`);
  } else if (c.op === 'in') {
    if (!Array.isArray(c.value) || c.value.length === 0 || c.value.length > 20 || !c.value.every((v) => ['string', 'number', 'boolean'].includes(typeof v))) err(`${path}.value`, 'in needs a list of 1 to 20 scalar values');
  } else if (['gt', 'gte', 'lt', 'lte'].includes(c.op as string)) {
    if (typeof c.value !== 'number') err(`${path}.value`, `${c.op} needs a number`);
  } else if (!['string', 'number', 'boolean'].includes(typeof c.value)) {
    err(`${path}.value`, `${c.op} needs text, a number or true/false`);
  }
}
