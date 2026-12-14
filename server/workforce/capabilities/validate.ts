/**
 * Validation for the workforce data: capability packs, the five teams and plugin connections. Pure: every outside
 * fact (roles, tool handler status, bridge events, the Front Desk contract) comes in through PackContext, so this
 * file runs without a database or installed packages.
 *
 * Errors make an item unusable. Warnings are facts the catalogue page shows ("2 tools have no handler yet").
 */
import {
  DUTY_ID_PATTERN,
  MAX_RUNS_PER_DAY_CEILING,
  MIN_SCHEDULE_MINUTES,
  PACK_ID_PATTERN,
  RECORD_OWNERS,
  RELEASE_STATES,
  TEAM_IDS,
  WORKLOADS,
  WP_SLUG_PATTERN,
  type CapabilityPack,
  type FunctionalTeam,
  type PackContext,
  type PackIssue,
  type PackReadiness,
  type PackValidation,
  type PluginConnection,
  type ScheduleTrigger,
  type TeamId,
  type WorkforceCatalogue,
} from './types.ts';

const PACK_KEYS = ['id', 'version', 'name', 'description', 'recordOwner', 'primaryTeams', 'workload', 'releaseState', 'assistant', 'roles', 'notes'];
const ROLE_KEYS = ['roleId', 'teams', 'duties'];
const DUTY_KEYS = ['id', 'trigger', 'task', 'tools'];
const TEAM_KEYS = ['id', 'version', 'name', 'description', 'coordinator', 'limits'];
const LIMIT_KEYS = ['maxRunsPerDay', 'runBudget'];
const CONNECTION_KEYS = ['id', 'version', 'name', 'description', 'target', 'capabilities', 'releaseState', 'notes'];
const MAX_PACK_ROLES = 15;
const MAX_DUTIES_PER_ROLE = 10;
const MAX_CONNECTION_PACKS = 20;
const MAX_TOKENS_CEILING = 1_000_000;
const MAX_TOOL_CALLS_CEILING = 100;
const DAY_MINUTES = 24 * 60;
const MAX_SCHEDULE_MINUTES = 31 * DAY_MINUTES;

/** Kept in step with LITERAL_RULES in catalogue/role.schema.ts, but simpler: free text here is short. */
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

function isTeamId(value: unknown): value is TeamId {
  return (TEAM_IDS as readonly unknown[]).includes(value);
}

function result(errors: PackIssue[], warnings: PackIssue[]): PackValidation {
  return { ok: errors.length === 0, errors, warnings };
}

/** Parses "1h", "1d", "7d" (and "90m") into minutes. Returns null when the text is not one of those shapes. */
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

function checkHeader(
  item: Record<string, unknown>,
  idExample: string,
  errors: PackIssue[],
): void {
  if (typeof item.id !== 'string' || item.id.length > 64 || !PACK_ID_PATTERN.test(item.id)) {
    errors.push({ path: 'id', message: `id must be kebab case, e.g. "${idExample}"` });
  }
  if (typeof item.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(item.version)) {
    errors.push({ path: 'version', message: 'version must look like "1.0.0"' });
  }
  if (!isText(item.name, 3, 80)) errors.push({ path: 'name', message: 'name must be 3 to 80 characters' });
  if (!isText(item.description, 20, 400)) errors.push({ path: 'description', message: 'description must be 20 to 400 characters' });
  else if (hasLiteral(item.description)) errors.push({ path: 'description', message: 'description must not hold an address, number, link or key' });
  if (item.notes !== undefined) {
    if (!Array.isArray(item.notes) || item.notes.length > 10 || !item.notes.every((n) => isText(n, 3, 200))) {
      errors.push({ path: 'notes', message: 'notes must be up to 10 lines of 3 to 200 characters' });
    }
  }
  if ('releaseState' in item && !(RELEASE_STATES as readonly unknown[]).includes(item.releaseState)) {
    errors.push({ path: 'releaseState', message: `releaseState must be one of ${RELEASE_STATES.join(', ')}` });
  }
}

function validateSchedule(trigger: ScheduleTrigger, path: string, errors: PackIssue[]): void {
  unknownKeys(trigger as unknown as Record<string, unknown>, ['type', 'every', 'at'], path, errors);
  const minutes = parseEvery(trigger.every);
  if (minutes === null) {
    errors.push({ path: `${path}.every`, message: 'every must look like "1h", "1d" or "7d"' });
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

/** Every role a pack names: the Assistant and the specialists. */
export function packRoleIds(pack: CapabilityPack): string[] {
  const ids = new Set<string>();
  if (pack.assistant?.roleId) ids.add(pack.assistant.roleId);
  for (const entry of pack.roles ?? []) ids.add(entry.roleId);
  return [...ids];
}

/** Every tool the pack's roles carry. */
export function packTools(pack: CapabilityPack, getRole: PackContext['getRole']): string[] {
  const tools = new Set<string>();
  for (const roleId of packRoleIds(pack)) for (const tool of getRole(roleId)?.tools ?? []) tools.add(tool);
  return [...tools].sort();
}

/** Events the pack's duties listen for. */
export function packEvents(pack: CapabilityPack): string[] {
  const events = new Set<string>();
  for (const entry of pack.roles ?? []) {
    for (const duty of entry.duties ?? []) if (duty?.trigger?.type === 'event') events.add(duty.trigger.event);
  }
  return [...events].sort();
}

export function validateCapabilityPack(input: unknown, ctx: PackContext): PackValidation {
  const errors: PackIssue[] = [];
  const warnings: PackIssue[] = [];
  if (!isPlainObject(input)) {
    errors.push({ path: '', message: 'a pack must be an object' });
    return result(errors, warnings);
  }
  const pack = input as unknown as CapabilityPack;
  unknownKeys(input, PACK_KEYS, '', errors);
  checkHeader(input, 'scheduling-enquiries', errors);
  if (!(WORKLOADS as readonly unknown[]).includes(pack.workload)) {
    errors.push({ path: 'workload', message: `workload must be one of ${WORKLOADS.join(', ')}` });
  }
  if (!(RECORD_OWNERS as readonly unknown[]).includes(pack.recordOwner)) {
    errors.push({ path: 'recordOwner', message: `recordOwner must be one of ${RECORD_OWNERS.join(', ')}` });
  }
  const primary: TeamId[] = [];
  if (!Array.isArray(pack.primaryTeams) || pack.primaryTeams.length === 0) {
    errors.push({ path: 'primaryTeams', message: `primaryTeams must name one or more of ${TEAM_IDS.join(', ')}` });
  } else {
    for (const team of pack.primaryTeams as readonly unknown[]) {
      if (!isTeamId(team)) errors.push({ path: 'primaryTeams', message: `"${String(team)}" is not one of ${TEAM_IDS.join(', ')}` });
      else if (primary.includes(team)) errors.push({ path: 'primaryTeams', message: `"${team}" is listed twice` });
      else primary.push(team);
    }
  }

  if (pack.assistant !== undefined) {
    if (!isPlainObject(pack.assistant) || typeof pack.assistant.roleId !== 'string') {
      errors.push({ path: 'assistant.roleId', message: 'assistant needs a roleId' });
    } else {
      unknownKeys(pack.assistant as unknown as Record<string, unknown>, ['roleId'], 'assistant', errors);
      if (!ctx.getRole(pack.assistant.roleId)) errors.push({ path: 'assistant.roleId', message: `unknown role "${pack.assistant.roleId}"` });
    }
  }

  const roles: unknown[] = Array.isArray(pack.roles) ? [...pack.roles] : [];
  if (!Array.isArray(pack.roles)) errors.push({ path: 'roles', message: 'roles must be a list (it may be empty while the pack is planned)' });
  if (roles.length > MAX_PACK_ROLES) errors.push({ path: 'roles', message: `a pack may have at most ${MAX_PACK_ROLES} roles` });
  if (roles.length === 0 && !pack.assistant) {
    const issue = { path: 'roles', message: 'this pack has no roles yet' };
    if (pack.releaseState === 'available') errors.push(issue);
    else warnings.push(issue);
  }

  const seenRoles = new Set<string>();
  const dutyIds = new Set<string>();
  roles.forEach((raw, i) => {
    const path = `roles[${i}]`;
    if (!isPlainObject(raw) || typeof raw.roleId !== 'string') {
      errors.push({ path: `${path}.roleId`, message: 'each role needs a roleId' });
      return;
    }
    unknownKeys(raw, ROLE_KEYS, path, errors);
    const roleId = raw.roleId;
    if (seenRoles.has(roleId)) errors.push({ path: `${path}.roleId`, message: `role "${roleId}" is listed twice` });
    seenRoles.add(roleId);
    const role = ctx.getRole(roleId);
    if (!role) {
      errors.push({ path: `${path}.roleId`, message: `unknown role "${roleId}"` });
      return;
    }
    if (!Array.isArray(raw.teams) || raw.teams.length === 0) {
      errors.push({ path: `${path}.teams`, message: 'each role works on at least one team' });
    } else {
      for (const team of raw.teams as unknown[]) {
        if (!isTeamId(team)) errors.push({ path: `${path}.teams`, message: `"${String(team)}" is not one of ${TEAM_IDS.join(', ')}` });
        else if (!primary.includes(team)) errors.push({ path: `${path}.teams`, message: `"${team}" is not one of this pack's primaryTeams` });
      }
    }
    const duties = raw.duties === undefined ? [] : raw.duties;
    if (!Array.isArray(duties) || duties.length > MAX_DUTIES_PER_ROLE) {
      errors.push({ path: `${path}.duties`, message: `duties must be a list of at most ${MAX_DUTIES_PER_ROLE}` });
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
          const issue = { path: `${dpath}.trigger.event`, message: `"${event}" is not raised yet, so this duty waits until it is` };
          if (pack.releaseState === 'available') errors.push(issue);
          else warnings.push(issue);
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

  // Tools against what is live, only once the roles resolve.
  if (errors.length === 0) {
    for (const tool of packTools(pack, ctx.getRole)) {
      const status = ctx.toolStatus(tool);
      if (status === 'undeclared') {
        errors.push({ path: 'roles', message: `tool "${tool}" is not declared by any catalogue role` });
      } else if (status === 'not_implemented') {
        const issue = { path: 'roles', message: `tool "${tool}" has no handler yet` };
        if (pack.releaseState === 'available') errors.push(issue);
        else warnings.push(issue);
      }
    }
  }
  return result(errors, warnings);
}

export function validateFunctionalTeam(input: unknown, ctx: PackContext): PackValidation {
  const errors: PackIssue[] = [];
  const warnings: PackIssue[] = [];
  if (!isPlainObject(input)) {
    errors.push({ path: '', message: 'a team must be an object' });
    return result(errors, warnings);
  }
  unknownKeys(input, TEAM_KEYS, '', errors);
  checkHeader(input, 'sales', errors);
  if (!isTeamId(input.id)) errors.push({ path: 'id', message: `a team id must be one of ${TEAM_IDS.join(', ')}` });
  const coordinator = typeof input.coordinator === 'string' ? input.coordinator : '';
  if (!coordinator || !ctx.getRole(coordinator)) {
    errors.push({ path: 'coordinator', message: `unknown coordinator role "${String(input.coordinator)}"` });
  }
  if (input.limits !== undefined) {
    const limits = input.limits as unknown;
    if (!isPlainObject(limits)) {
      errors.push({ path: 'limits', message: 'limits must be an object' });
    } else {
      unknownKeys(limits, LIMIT_KEYS, 'limits', errors);
      const perDay = limits.maxRunsPerDay;
      if (perDay !== undefined && (!Number.isInteger(perDay) || (perDay as number) < 1 || (perDay as number) > MAX_RUNS_PER_DAY_CEILING)) {
        errors.push({ path: 'limits.maxRunsPerDay', message: `maxRunsPerDay must be a whole number from 1 to ${MAX_RUNS_PER_DAY_CEILING}` });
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
            path: 'limits.runBudget',
            message: `runBudget needs maxTokens 1 to ${MAX_TOKENS_CEILING} and maxToolCalls 1 to ${MAX_TOOL_CALLS_CEILING}`,
          });
        }
      }
    }
  }
  if (errors.length === 0) {
    for (const tool of ctx.getRole(coordinator)?.tools ?? []) {
      const status = ctx.toolStatus(tool);
      if (status === 'undeclared') errors.push({ path: 'coordinator', message: `tool "${tool}" is not declared by any catalogue role` });
      else if (status === 'not_implemented') warnings.push({ path: 'coordinator', message: `tool "${tool}" has no handler yet` });
    }
  }
  return result(errors, warnings);
}

/** Validates one connection. `packIds` are the ids of the packs it may name; `packStates` their release states. */
export function validatePluginConnection(
  input: unknown,
  ctx: PackContext,
  packs: readonly Pick<CapabilityPack, 'id' | 'releaseState'>[],
): PackValidation {
  const errors: PackIssue[] = [];
  const warnings: PackIssue[] = [];
  if (!isPlainObject(input)) {
    errors.push({ path: '', message: 'a connection must be an object' });
    return result(errors, warnings);
  }
  unknownKeys(input, CONNECTION_KEYS, '', errors);
  checkHeader(input, 'front-desk', errors);

  const target = input.target as unknown;
  if (!isPlainObject(target)) {
    errors.push({ path: 'target', message: 'target is required' });
  } else if (target.kind === 'wordpress_plugin') {
    unknownKeys(target, ['kind', 'slug', 'contract'], 'target', errors);
    if (typeof target.slug !== 'string' || target.slug.length > 100 || !WP_SLUG_PATTERN.test(target.slug)) {
      errors.push({ path: 'target.slug', message: 'slug must be a WordPress plugin slug: lowercase letters, digits and hyphens' });
    }
    if (target.contract !== undefined) {
      if (target.contract !== 'tzfd-ai/1') {
        errors.push({ path: 'target.contract', message: 'contract must be "tzfd-ai/1" or left out' });
      } else {
        const features = ctx.contractFeatures ?? {};
        for (const feature of ['assistant.turn', 'agent.run']) {
          if (!features[feature]) errors.push({ path: 'target.contract', message: `the contract has no "${feature}" feature` });
        }
      }
    }
  } else if (target.kind === 'app') {
    unknownKeys(target, ['kind', 'appId'], 'target', errors);
    if (typeof target.appId !== 'string' || target.appId.length > 64 || !PACK_ID_PATTERN.test(target.appId)) {
      errors.push({ path: 'target.appId', message: 'appId must be kebab case, e.g. "supercharged"' });
    }
  } else if (target.kind === 'connector') {
    unknownKeys(target, ['kind', 'connectorId'], 'target', errors);
    if (typeof target.connectorId !== 'string' || target.connectorId.length > 64 || !PACK_ID_PATTERN.test(target.connectorId)) {
      errors.push({ path: 'target.connectorId', message: 'connectorId must be kebab case, e.g. "jobber"' });
    }
  } else {
    errors.push({ path: 'target.kind', message: 'target.kind must be "wordpress_plugin", "app" or "connector"' });
  }

  const caps = Array.isArray(input.capabilities) ? (input.capabilities as unknown[]) : null;
  if (!caps || caps.length === 0 || caps.length > MAX_CONNECTION_PACKS) {
    errors.push({ path: 'capabilities', message: `capabilities must list 1 to ${MAX_CONNECTION_PACKS} pack ids` });
  } else {
    const seen = new Set<string>();
    for (const id of caps) {
      const pack = packs.find((p) => p.id === id);
      if (typeof id !== 'string' || !pack) {
        errors.push({ path: 'capabilities', message: `unknown capability pack "${String(id)}"` });
        continue;
      }
      if (seen.has(id)) errors.push({ path: 'capabilities', message: `"${id}" is listed twice` });
      seen.add(id);
      if (input.releaseState === 'available' && pack.releaseState !== 'available') {
        errors.push({ path: 'capabilities', message: `an available connection cannot use the planned pack "${id}"` });
      }
    }
  }
  return result(errors, warnings);
}

/** Roles on one team across the given packs, in pack order. */
export function teamMemberIds(teamId: TeamId, packs: readonly CapabilityPack[]): string[] {
  const ids: string[] = [];
  for (const pack of packs) {
    for (const entry of pack.roles ?? []) {
      if (entry.teams?.includes(teamId) && !ids.includes(entry.roleId)) ids.push(entry.roleId);
    }
  }
  return ids;
}

/**
 * Validates everything together: exactly the five teams, unique ids, every pack, every connection, and that no
 * team lead is also listed as a pack specialist.
 */
export function validateWorkforceCatalogue(
  catalogue: WorkforceCatalogue,
  ctx: PackContext,
): { ok: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const collect = (prefix: string, v: PackValidation) => {
    for (const e of v.errors) errors.push(`${prefix} ${e.path}: ${e.message}`);
    for (const w of v.warnings) warnings.push(`${prefix} ${w.path}: ${w.message}`);
  };
  const unique = (kind: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) errors.push(`duplicate ${kind} id "${id}"`);
      seen.add(id);
    }
  };
  unique('pack', catalogue.packs.map((p) => p.id));
  unique('team', catalogue.teams.map((t) => t.id));
  unique('connection', catalogue.connections.map((c) => c.id));

  for (const id of TEAM_IDS) {
    if (!catalogue.teams.some((t) => t.id === id)) errors.push(`team "${id}" is missing`);
  }
  for (const team of catalogue.teams) {
    collect(`team ${team.id}`, validateFunctionalTeam(team, ctx));
    if (isTeamId(team.id) && teamMemberIds(team.id, catalogue.packs).length === 0) {
      warnings.push(`team ${team.id}: no pack places a role on this team yet`);
    }
  }
  const leads = new Set(catalogue.teams.map((t) => t.coordinator));
  for (const pack of catalogue.packs) {
    collect(`pack ${pack.id}`, validateCapabilityPack(pack, ctx));
    for (const entry of pack.roles ?? []) {
      if (leads.has(entry.roleId)) errors.push(`pack ${pack.id}: "${entry.roleId}" leads a team and cannot also be a specialist`);
    }
  }
  for (const connection of catalogue.connections) {
    collect(`connection ${connection.id}`, validatePluginConnection(connection, ctx, catalogue.packs));
  }
  return { ok: errors.length === 0, errors, warnings };
}

/** Plain-language readiness of one pack for the catalogue page. */
export function packReadiness(pack: CapabilityPack, ctx: PackContext): PackReadiness {
  const validation = validateCapabilityPack(pack, ctx);
  const blockers: string[] = validation.errors.map((e) => (e.path ? `${e.path}: ${e.message}` : e.message));
  if (pack.releaseState !== 'available') blockers.push('this pack is planned and is not switched on yet');
  const toolsNotLive = packTools(pack, ctx.getRole).filter((tool) => ctx.toolStatus(tool) !== 'live');
  const eventsNotLive = packEvents(pack).filter((event) => !ctx.liveEvents.includes(event));
  return {
    packId: typeof pack.id === 'string' ? pack.id : '',
    assignable: validation.ok && pack.releaseState === 'available' && toolsNotLive.length === 0 && eventsNotLive.length === 0,
    blockers,
    toolsNotLive,
    eventsNotLive,
  };
}
