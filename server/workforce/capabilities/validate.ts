/**
 * Validation for capability packs. Pure: every outside fact (roles, tool handler status, bridge events, the
 * Front Desk contract) comes in through PackContext, so this file runs without a database or installed packages.
 *
 * Errors make a pack unusable. Warnings are facts the catalogue page shows ("2 tools have no handler yet").
 */
import {
  ASSIGNMENT_MODES,
  DUTY_ID_PATTERN,
  MAX_RUNS_PER_DAY_CEILING,
  MIN_SCHEDULE_MINUTES,
  PACK_ID_PATTERN,
  RELEASE_STATES,
  WORKLOADS,
  WP_SLUG_PATTERN,
  type CapabilityPack,
  type PackContext,
  type PackIssue,
  type PackReadiness,
  type PackRole,
  type PackValidation,
  type ScheduleTrigger,
} from './types.ts';

const TOP_KEYS = ['id', 'version', 'name', 'description', 'target', 'workload', 'releaseState', 'assistant', 'team', 'notes'];
const TEAM_KEYS = ['coordinator', 'members', 'limits'];
const MEMBER_KEYS = ['roleId', 'duties'];
const DUTY_KEYS = ['id', 'trigger', 'task', 'tools'];
const LIMIT_KEYS = ['maxRunsPerDay', 'runBudget'];
const MAX_MEMBERS = 12;
const MAX_DUTIES_PER_MEMBER = 10;
const MAX_TOKENS_CEILING = 1_000_000;
const MAX_TOOL_CALLS_CEILING = 100;
const DAY_MINUTES = 24 * 60;
const MAX_SCHEDULE_MINUTES = 31 * DAY_MINUTES;

/** Kept in step with LITERAL_RULES in catalogue/role.schema.ts, but simpler: a pack's free text is short. */
const LITERAL_PATTERNS: readonly RegExp[] = [
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/,
  /\d[\d\s().-]{7,}\d/,
  /\b(?:sk|pk)_[A-Za-z0-9]{8,}/,
  /\b(?:api[_-]?key|secret|token|password)\s*[:=]/i,
  /https?:\/\//i,
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isText(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.trim().length >= min && value.length <= max;
}

function hasLiteral(text: string): boolean {
  return LITERAL_PATTERNS.some((pattern) => pattern.test(text));
}

/** Parses "15m", "2h", "1d", "7d" into minutes. Returns null when the text is not one of those shapes. */
export function parseEvery(every: unknown): number | null {
  if (typeof every !== 'string') return null;
  const match = /^([1-9][0-9]{0,3})([mhd])$/.exec(every);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2];
  return unit === 'm' ? amount : unit === 'h' ? amount * 60 : amount * DAY_MINUTES;
}

/** Parses a local "HH:MM" into minutes after midnight, or null. */
export function parseAt(at: unknown): number | null {
  if (typeof at !== 'string') return null;
  const match = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(at);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function unknownKeys(value: Record<string, unknown>, allowed: readonly string[], path: string, errors: PackIssue[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) errors.push({ path: path ? `${path}.${key}` : key, message: `unknown field "${key}"` });
  }
}

/** Roles a coordinator can reach by delegation, following handoffTo inside the team only (as team.ts planDelegation does). */
export function reachableFrom(coordinator: string, teamRoleIds: readonly string[], getRole: (id: string) => PackRole | undefined): Set<string> {
  const inTeam = new Set(teamRoleIds);
  const seen = new Set<string>([coordinator]);
  const queue = [coordinator];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const next of getRole(current)?.handoffTo ?? []) {
      if (inTeam.has(next) && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  seen.delete(coordinator);
  return seen;
}

/** Every tool a mode would give its agents. The Assistant gets its role's tools; the Team gets every member's and the coordinator's. */
export function toolsForMode(pack: CapabilityPack, mode: 'assistant' | 'team', getRole: (id: string) => PackRole | undefined): string[] {
  const roleIds = mode === 'assistant'
    ? (pack.assistant ? [pack.assistant.roleId] : [])
    : (pack.team ? [pack.team.coordinator, ...pack.team.members.map((m) => m.roleId)] : []);
  const tools = new Set<string>();
  for (const roleId of roleIds) for (const tool of getRole(roleId)?.tools ?? []) tools.add(tool);
  return [...tools].sort();
}

/** Events the Team's duties listen for. */
export function eventsUsed(pack: CapabilityPack): string[] {
  const events = new Set<string>();
  for (const member of pack.team?.members ?? []) {
    for (const duty of member.duties ?? []) if (duty?.trigger?.type === 'event') events.add(duty.trigger.event);
  }
  return [...events].sort();
}

function validateTarget(pack: CapabilityPack, ctx: PackContext, errors: PackIssue[]): void {
  const target = pack.target as unknown;
  if (!isPlainObject(target)) {
    errors.push({ path: 'target', message: 'target is required' });
    return;
  }
  if (target.kind === 'wordpress_plugin') {
    unknownKeys(target, ['kind', 'slug', 'contract'], 'target', errors);
    if (typeof target.slug !== 'string' || target.slug.length > 100 || !WP_SLUG_PATTERN.test(target.slug)) {
      errors.push({ path: 'target.slug', message: 'slug must be a WordPress plugin slug: lowercase letters, digits and hyphens' });
    }
    if (target.contract !== undefined) {
      if (target.contract !== 'tzfd-ai/1') {
        errors.push({ path: 'target.contract', message: 'contract must be "tzfd-ai/1" or left out' });
      } else {
        const features = ctx.contractFeatures ?? {};
        if (pack.assistant && !features['assistant.turn']) {
          errors.push({ path: 'target.contract', message: 'the contract has no "assistant.turn" feature for the Assistant' });
        }
        if (pack.team && !features['agent.run']) {
          errors.push({ path: 'target.contract', message: 'the contract has no "agent.run" feature for the Team' });
        }
      }
    }
  } else if (target.kind === 'app') {
    unknownKeys(target, ['kind', 'appId'], 'target', errors);
    if (typeof target.appId !== 'string' || target.appId.length > 64 || !PACK_ID_PATTERN.test(target.appId)) {
      errors.push({ path: 'target.appId', message: 'appId must be kebab case, e.g. "sorted"' });
    }
  } else if (target.kind === 'connector') {
    unknownKeys(target, ['kind', 'connectorId'], 'target', errors);
    if (typeof target.connectorId !== 'string' || target.connectorId.length > 64 || !PACK_ID_PATTERN.test(target.connectorId)) {
      errors.push({ path: 'target.connectorId', message: 'connectorId must be kebab case, e.g. "jobber"' });
    }
  } else {
    errors.push({ path: 'target.kind', message: 'target.kind must be "wordpress_plugin", "app" or "connector"' });
  }
}

function validateSchedule(trigger: ScheduleTrigger, path: string, errors: PackIssue[]): void {
  unknownKeys(trigger as unknown as Record<string, unknown>, ['type', 'every', 'at'], path, errors);
  const minutes = parseEvery(trigger.every);
  if (minutes === null) {
    errors.push({ path: `${path}.every`, message: 'every must look like "15m", "2h" or "1d"' });
    return;
  }
  if (minutes < MIN_SCHEDULE_MINUTES) {
    errors.push({ path: `${path}.every`, message: `a duty may run at most every ${MIN_SCHEDULE_MINUTES} minutes` });
  }
  if (minutes > MAX_SCHEDULE_MINUTES) errors.push({ path: `${path}.every`, message: 'a duty must run at least every 31 days' });
  if (trigger.at !== undefined) {
    if (parseAt(trigger.at) === null) errors.push({ path: `${path}.at`, message: 'at must be a local time "HH:MM"' });
    else if (minutes % DAY_MINUTES !== 0) errors.push({ path: `${path}.at`, message: 'at is only allowed when every is whole days' });
  }
}

export function validateCapabilityPack(input: unknown, ctx: PackContext): PackValidation {
  const errors: PackIssue[] = [];
  const warnings: PackIssue[] = [];
  const done = (): PackValidation => ({ ok: errors.length === 0, errors, warnings });

  if (!isPlainObject(input)) {
    errors.push({ path: '', message: 'a pack must be an object' });
    return done();
  }
  const pack = input as unknown as CapabilityPack;
  unknownKeys(input, TOP_KEYS, '', errors);

  if (typeof pack.id !== 'string' || pack.id.length > 64 || !PACK_ID_PATTERN.test(pack.id)) {
    errors.push({ path: 'id', message: 'id must be kebab case, e.g. "scheduling-enquiries"' });
  }
  if (typeof pack.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(pack.version)) {
    errors.push({ path: 'version', message: 'version must look like "1.0.0"' });
  }
  if (!isText(pack.name, 3, 80)) errors.push({ path: 'name', message: 'name must be 3 to 80 characters' });
  if (!isText(pack.description, 20, 400)) errors.push({ path: 'description', message: 'description must be 20 to 400 characters' });
  else if (hasLiteral(pack.description)) errors.push({ path: 'description', message: 'description must not hold an address, number, link or key' });
  if (!(WORKLOADS as readonly unknown[]).includes(pack.workload)) {
    errors.push({ path: 'workload', message: `workload must be one of ${WORKLOADS.join(', ')}` });
  }
  if (!(RELEASE_STATES as readonly unknown[]).includes(pack.releaseState)) {
    errors.push({ path: 'releaseState', message: `releaseState must be one of ${RELEASE_STATES.join(', ')}` });
  }
  if (pack.notes !== undefined) {
    if (!Array.isArray(pack.notes) || pack.notes.length > 10 || !pack.notes.every((n) => isText(n, 3, 200))) {
      errors.push({ path: 'notes', message: 'notes must be up to 10 lines of 3 to 200 characters' });
    }
  }
  validateTarget(pack, ctx, errors);

  if (!pack.assistant && !pack.team) {
    errors.push({ path: '', message: 'a pack needs an assistant, a team, or both' });
  }

  // Assistant.
  if (pack.assistant !== undefined) {
    if (!isPlainObject(pack.assistant) || typeof pack.assistant.roleId !== 'string') {
      errors.push({ path: 'assistant.roleId', message: 'assistant needs a roleId' });
    } else {
      unknownKeys(pack.assistant as unknown as Record<string, unknown>, ['roleId'], 'assistant', errors);
      if (!ctx.getRole(pack.assistant.roleId)) {
        errors.push({ path: 'assistant.roleId', message: `unknown role "${pack.assistant.roleId}"` });
      }
    }
  }

  // Team.
  const dutyIds = new Set<string>();
  if (pack.team !== undefined) {
    const team = pack.team as unknown;
    if (!isPlainObject(team)) {
      errors.push({ path: 'team', message: 'team must be an object' });
    } else {
      unknownKeys(team, TEAM_KEYS, 'team', errors);
      const coordinator = typeof team.coordinator === 'string' ? team.coordinator : '';
      if (!coordinator || !ctx.getRole(coordinator)) {
        errors.push({ path: 'team.coordinator', message: `unknown coordinator role "${String(team.coordinator)}"` });
      }
      const members = Array.isArray(team.members) ? team.members : [];
      if (members.length === 0) errors.push({ path: 'team.members', message: 'a team needs at least one member besides the coordinator' });
      if (members.length > MAX_MEMBERS) errors.push({ path: 'team.members', message: `a team may have at most ${MAX_MEMBERS} members` });

      const memberIds: string[] = [];
      members.forEach((raw: unknown, i: number) => {
        const path = `team.members[${i}]`;
        if (!isPlainObject(raw) || typeof raw.roleId !== 'string') {
          errors.push({ path: `${path}.roleId`, message: 'member needs a roleId' });
          return;
        }
        unknownKeys(raw, MEMBER_KEYS, path, errors);
        const roleId = raw.roleId;
        if (roleId === coordinator) errors.push({ path: `${path}.roleId`, message: 'the coordinator is listed once, under team.coordinator' });
        if (memberIds.includes(roleId)) errors.push({ path: `${path}.roleId`, message: `duplicate member "${roleId}"` });
        memberIds.push(roleId);
        const role = ctx.getRole(roleId);
        if (!role) {
          errors.push({ path: `${path}.roleId`, message: `unknown role "${roleId}"` });
          return;
        }
        const duties = raw.duties === undefined ? [] : raw.duties;
        if (!Array.isArray(duties) || duties.length > MAX_DUTIES_PER_MEMBER) {
          errors.push({ path: `${path}.duties`, message: `duties must be a list of at most ${MAX_DUTIES_PER_MEMBER}` });
          return;
        }
        duties.forEach((duty: unknown, d: number) => {
          const dpath = `${path}.duties[${d}]`;
          if (!isPlainObject(duty)) {
            errors.push({ path: dpath, message: 'duty must be an object' });
            return;
          }
          unknownKeys(duty, DUTY_KEYS, dpath, errors);
          if (typeof duty.id !== 'string' || duty.id.length > 64 || !DUTY_ID_PATTERN.test(duty.id)) {
            errors.push({ path: `${dpath}.id`, message: 'duty id must be lowercase, e.g. "daily-unpaid-check"' });
          } else if (dutyIds.has(duty.id)) {
            errors.push({ path: `${dpath}.id`, message: `duty id "${duty.id}" is used twice in this pack` });
          } else {
            dutyIds.add(duty.id);
          }
          if (!isText(duty.task, 10, 300)) errors.push({ path: `${dpath}.task`, message: 'task must be 10 to 300 characters' });
          else if (hasLiteral(duty.task)) errors.push({ path: `${dpath}.task`, message: 'task must not hold an address, number, link or key' });

          const trigger = duty.trigger as unknown;
          if (!isPlainObject(trigger)) {
            errors.push({ path: `${dpath}.trigger`, message: 'trigger is required' });
          } else if (trigger.type === 'schedule') {
            validateSchedule(trigger as unknown as ScheduleTrigger, `${dpath}.trigger`, errors);
          } else if (trigger.type === 'event') {
            unknownKeys(trigger, ['type', 'event'], `${dpath}.trigger`, errors);
            const event = trigger.event;
            if (typeof event !== 'string' || !ctx.events.includes(event)) {
              errors.push({ path: `${dpath}.trigger.event`, message: `event must be one of ${ctx.events.join(', ')}` });
            } else if (!ctx.liveEvents.includes(event)) {
              warnings.push({ path: `${dpath}.trigger.event`, message: `"${event}" is not raised yet, so this duty waits until it is` });
            }
          } else {
            errors.push({ path: `${dpath}.trigger.type`, message: 'trigger.type must be "schedule" or "event"' });
          }

          if (duty.tools !== undefined) {
            if (!Array.isArray(duty.tools)) {
              errors.push({ path: `${dpath}.tools`, message: 'tools must be a list' });
            } else {
              for (const tool of duty.tools) {
                if (typeof tool !== 'string' || !role.tools.includes(tool)) {
                  errors.push({ path: `${dpath}.tools`, message: `"${String(tool)}" is not one of ${roleId}'s tools` });
                }
              }
            }
          }
        });
      });

      // Reachability: the coordinator delegates along handoffTo inside the team.
      if (coordinator && ctx.getRole(coordinator)) {
        const reach = reachableFrom(coordinator, memberIds, ctx.getRole);
        members.forEach((raw: unknown, i: number) => {
          if (!isPlainObject(raw) || typeof raw.roleId !== 'string' || !ctx.getRole(raw.roleId)) return;
          if (reach.has(raw.roleId)) return;
          const hasDuties = Array.isArray(raw.duties) && raw.duties.length > 0;
          if (hasDuties) {
            warnings.push({
              path: `team.members[${i}].roleId`,
              message: `the coordinator cannot delegate to "${raw.roleId}"; it only does its own duties`,
            });
          } else {
            errors.push({
              path: `team.members[${i}].roleId`,
              message: `"${raw.roleId}" has no duties and the coordinator cannot delegate to it, so it would never work`,
            });
          }
        });
      }

      // Limits.
      if (team.limits !== undefined) {
        const limits = team.limits as unknown;
        if (!isPlainObject(limits)) {
          errors.push({ path: 'team.limits', message: 'limits must be an object' });
        } else {
          unknownKeys(limits, LIMIT_KEYS, 'team.limits', errors);
          const perDay = limits.maxRunsPerDay;
          if (perDay !== undefined && (!Number.isInteger(perDay) || (perDay as number) < 1 || (perDay as number) > MAX_RUNS_PER_DAY_CEILING)) {
            errors.push({ path: 'team.limits.maxRunsPerDay', message: `maxRunsPerDay must be a whole number from 1 to ${MAX_RUNS_PER_DAY_CEILING}` });
          }
          const budget = limits.runBudget as unknown;
          if (budget !== undefined) {
            if (
              !isPlainObject(budget) ||
              Object.keys(budget).some((k) => k !== 'maxTokens' && k !== 'maxToolCalls') ||
              !Number.isInteger(budget.maxTokens) || (budget.maxTokens as number) < 1 || (budget.maxTokens as number) > MAX_TOKENS_CEILING ||
              !Number.isInteger(budget.maxToolCalls) || (budget.maxToolCalls as number) < 1 || (budget.maxToolCalls as number) > MAX_TOOL_CALLS_CEILING
            ) {
              errors.push({
                path: 'team.limits.runBudget',
                message: `runBudget needs maxTokens 1 to ${MAX_TOKENS_CEILING} and maxToolCalls 1 to ${MAX_TOOL_CALLS_CEILING}`,
              });
            }
          }
        }
      }
    }
  }

  // Tools and events against what is live, only once the roles resolve.
  if (errors.length === 0) {
    for (const mode of ASSIGNMENT_MODES) {
      if ((mode === 'assistant' && !pack.assistant) || (mode === 'team' && !pack.team)) continue;
      for (const tool of toolsForMode(pack, mode, ctx.getRole)) {
        const status = ctx.toolStatus(tool);
        if (status === 'undeclared') {
          errors.push({ path: mode, message: `tool "${tool}" is not declared by any catalogue role` });
        } else if (status === 'not_implemented') {
          const issue = { path: mode, message: `tool "${tool}" has no handler yet` };
          if (pack.releaseState === 'available') errors.push(issue);
          else if (!warnings.some((w) => w.message === issue.message)) warnings.push(issue);
        }
      }
    }
    if (pack.releaseState === 'available') {
      for (const event of eventsUsed(pack)) {
        if (!ctx.liveEvents.includes(event)) errors.push({ path: 'team', message: `an available pack cannot wait on "${event}", which is not raised yet` });
      }
    }
  }

  return done();
}

/** Plain-language readiness for the catalogue page and the assign route. */
export function packReadiness(pack: CapabilityPack, ctx: PackContext): PackReadiness {
  const validation = validateCapabilityPack(pack, ctx);
  const blockers: string[] = validation.errors.map((e) => (e.path ? `${e.path}: ${e.message}` : e.message));
  if (pack.releaseState !== 'available') blockers.push('this pack is planned and is not switched on yet');

  const notLive = (mode: 'assistant' | 'team'): string[] =>
    toolsForMode(pack, mode, ctx.getRole).filter((tool) => ctx.toolStatus(tool) !== 'live');
  const toolsNotLive = [...new Set([...notLive('assistant'), ...notLive('team')])].sort();
  const eventsNotLive = eventsUsed(pack).filter((event) => !ctx.liveEvents.includes(event));
  const base = validation.ok && pack.releaseState === 'available';

  return {
    packId: typeof pack.id === 'string' ? pack.id : '',
    assignable: base,
    modes: {
      assistant: base && Boolean(pack.assistant) && notLive('assistant').length === 0,
      team: base && Boolean(pack.team) && notLive('team').length === 0 && eventsNotLive.length === 0,
    },
    blockers,
    toolsNotLive,
    eventsNotLive,
  };
}
