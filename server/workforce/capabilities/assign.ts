/**
 * Switching the AI workforce on for one plugin connection and one company.
 *
 * Two modes, as issue 489 describes them:
 * - assistant: the reactive Assistant. One agent per pack Assistant role, capped at "suggest". It answers when a
 *   person asks and never acts on its own.
 * - team: one or more of the five functional Agent Teams. Each team is its lead plus the specialists that the
 *   connection's packs place on that team. Team mode also switches on the Assistant.
 *
 * Agents are shared across connections: a company has one Sales team, whichever plugins feed it. Connecting a
 * second plugin adds that plugin's specialists to the same team. Agent ids are stable, so applying the same plan
 * twice, or two connections that share a pack, never makes a second copy of an agent or a duty.
 *
 * planAssignment checks everything first and returns a plan, or one refusal with a plain reason. It never writes.
 * applyAssignment puts the plan's agents on the company's roster through the roster port (roster.ts), so the
 * workforce keeps one set of agents, autonomy caps and channel checks.
 *
 * Fail closed: a planned connection or pack, a tool with no handler, a duty waiting on an event that is not raised
 * yet, or a plugin the company has not connected all refuse the assignment. Nothing is half switched on.
 */
import type { AgentRosterPort, CreateAgentInput, RosterAgent } from '../roster.ts';
import type { TeamInput } from '../runtime/team.ts';
import {
  ASSISTANT_MAX_AUTONOMY,
  AUTONOMY_ORDER,
  TEAM_IDS,
  type AssignmentMode,
  type CapabilityPack,
  type DutyTrigger,
  type FunctionalTeam,
  type PackContext,
  type PackRole,
  type PluginConnection,
  type TeamId,
  type WorkforceCatalogue,
} from './types.ts';
import { packEvents, packReadiness, validateCapabilityPack, validateFunctionalTeam, validatePluginConnection } from './validate.ts';

export type AssignRefusal =
  | 'company_required'
  | 'mode_invalid'
  | 'teams_invalid'
  | 'invalid_connection'
  | 'connection_planned'
  | 'pack_planned'
  | 'no_assistant'
  | 'team_not_in_scope'
  | 'tools_not_live'
  | 'events_not_live'
  | 'target_not_connected';

export interface PlannedDuty {
  /** Stable key: "<packId>:<dutyId>". Two connections that share a pack plan the same key. */
  key: string;
  packId: string;
  dutyId: string;
  teamId: TeamId;
  roleId: string;
  agentId: string;
  trigger: DutyTrigger;
  task: string;
  tools: readonly string[];
}

export interface TeamLimits {
  maxRunsPerDay: number;
  runBudget: { maxTokens: number; maxToolCalls: number };
}

export interface AssignmentPlan {
  connectionId: string;
  connectionVersion: string;
  companyId: string;
  mode: AssignmentMode;
  /** The packs switched on. */
  packIds: string[];
  /** Agents to put on the roster: the Assistant agents first, then each team's lead and specialists. */
  agents: CreateAgentInput[];
  /** One runtime team per switched-on Agent Team. Build them with buildAssignedTeams (proactive.ts). */
  teams: TeamInput[];
  /** Proactive work, one entry per duty, run by one team. Empty for the Assistant only. */
  duties: PlannedDuty[];
  /** For a WordPress plugin on the Front Desk contract: the feature the site calls. */
  contractFeature: 'assistant.turn' | 'agent.run' | null;
  limits: Partial<Record<TeamId, TeamLimits>>;
}

export type PlanResult =
  | { ok: true; plan: AssignmentPlan }
  | { ok: false; reason: AssignRefusal; message: string; details?: string[] };

export interface PlanInput {
  connection: PluginConnection;
  mode: unknown;
  /** For mode "team": which of the five teams. Leave out for every team the connection's packs use. */
  teams?: unknown;
  companyId: unknown;
  context: PackContext;
  catalogue: WorkforceCatalogue;
  /**
   * True when the company has connected the target: a paired WordPress site, an installed app, an enabled connector.
   * Required. When it is not supplied the assignment is refused, never allowed.
   */
  isTargetConnected?: (companyId: string, target: PluginConnection['target']) => boolean | Promise<boolean>;
}

export const DEFAULT_MAX_RUNS_PER_DAY = 24;
export const DEFAULT_RUN_BUDGET = Object.freeze({ maxTokens: 20_000, maxToolCalls: 12 });
export const ASSISTANT_ROSTER_TEAM = 'assistant';

/** Stable roster agent id for an Assistant role. */
export function assistantAgentId(roleId: string): string {
  return `assistant--${roleId}`;
}

/** Stable roster agent id for one role on one functional team. */
export function teamAgentId(teamId: TeamId, roleId: string): string {
  return `${teamId}--${roleId}`;
}

/** Roster team id for a functional team. */
export function rosterTeamId(teamId: TeamId): string {
  return `team-${teamId}`;
}

function capAutonomy(autonomy: string | undefined, cap: string): string {
  const rank = (level: string | undefined) => (AUTONOMY_ORDER as readonly string[]).indexOf(level ?? 'assist');
  const own = rank(autonomy) < 0 ? 0 : rank(autonomy);
  return AUTONOMY_ORDER[Math.min(own, rank(cap))];
}

function agentFor(companyId: string, agentId: string, teamId: string, role: PackRole, autonomyCap: string): CreateAgentInput {
  return {
    companyId,
    roleId: role.id,
    agentId,
    teamId,
    channels: [...(role.channels ?? [])] as CreateAgentInput['channels'],
    autonomy: capAutonomy(role.autonomy, autonomyCap) as CreateAgentInput['autonomy'],
  };
}

function refuse(reason: AssignRefusal, message: string, details?: string[]): PlanResult {
  return details ? { ok: false, reason, message, details } : { ok: false, reason, message };
}

export async function planAssignment(input: PlanInput): Promise<PlanResult> {
  const { connection, context, catalogue } = input;
  const rawCompany: unknown = input.companyId;
  if (typeof rawCompany !== 'string' || rawCompany.trim() === '') return refuse('company_required', 'a company is required');
  const companyId: string = rawCompany;
  const rawMode: unknown = input.mode;
  if (rawMode !== 'assistant' && rawMode !== 'team') return refuse('mode_invalid', 'mode must be "assistant" or "team"');
  const mode: AssignmentMode = rawMode;

  let chosen: TeamId[] | null = null;
  if (input.teams !== undefined) {
    const raw = input.teams;
    if (mode !== 'team' || !Array.isArray(raw) || raw.length === 0 || !raw.every((t) => (TEAM_IDS as readonly unknown[]).includes(t))) {
      return refuse('teams_invalid', `teams must be a list of ${TEAM_IDS.join(', ')}, and only with mode "team"`);
    }
    chosen = TEAM_IDS.filter((t) => (raw as unknown[]).includes(t));
  }

  const connectionCheck = validatePluginConnection(connection, context, catalogue.packs);
  if (!connectionCheck.ok) {
    return refuse('invalid_connection', 'the plugin connection is not valid', connectionCheck.errors.map((e) => `${e.path}: ${e.message}`));
  }
  if (connection.releaseState !== 'available') {
    return refuse('connection_planned', `${connection.name} is planned and cannot be switched on yet`);
  }
  const packs = connection.capabilities.map((id) => catalogue.packs.find((p) => p.id === id) as CapabilityPack);
  for (const pack of packs) {
    const check = validateCapabilityPack(pack, context);
    if (!check.ok) return refuse('invalid_connection', `the ${pack.name} pack is not valid`, check.errors.map((e) => `${e.path}: ${e.message}`));
    if (pack.releaseState !== 'available') return refuse('pack_planned', `${pack.name} is planned and cannot be switched on yet`);
  }

  const assistantRoles = [...new Set(packs.filter((p) => p.assistant).map((p) => (p.assistant as { roleId: string }).roleId))];
  if (mode === 'assistant' && assistantRoles.length === 0) {
    return refuse('no_assistant', `${connection.name} has no Assistant`);
  }

  // Work out which teams and which specialists are in scope.
  const scope = new Map<TeamId, string[]>();
  if (mode === 'team') {
    const wanted = chosen ?? [...TEAM_IDS];
    for (const teamId of wanted) {
      const members: string[] = [];
      for (const pack of packs) {
        for (const entry of pack.roles) if (entry.teams.includes(teamId) && !members.includes(entry.roleId)) members.push(entry.roleId);
      }
      if (members.length > 0) scope.set(teamId, members);
      else if (chosen) return refuse('team_not_in_scope', `${connection.name} gives the ${teamId} team no work`);
    }
    if (scope.size === 0) return refuse('team_not_in_scope', `${connection.name} gives no team any work`);
  }

  const teamDefs = new Map<TeamId, FunctionalTeam>();
  for (const teamId of scope.keys()) {
    const team = catalogue.teams.find((t) => t.id === teamId);
    const check = team ? validateFunctionalTeam(team, context) : null;
    if (!team || !check || !check.ok) {
      return refuse('invalid_connection', `the ${teamId} team is not valid`, check?.errors.map((e) => `${e.path}: ${e.message}`));
    }
    teamDefs.set(teamId, team);
  }

  // Everything that will run must be live.
  const roleIds = new Set<string>(assistantRoles);
  for (const [teamId, members] of scope) {
    roleIds.add((teamDefs.get(teamId) as FunctionalTeam).coordinator);
    for (const id of members) roleIds.add(id);
  }
  const toolsNotLive = new Set<string>();
  for (const roleId of roleIds) {
    for (const tool of context.getRole(roleId)?.tools ?? []) if (context.toolStatus(tool) !== 'live') toolsNotLive.add(tool);
  }
  if (toolsNotLive.size > 0) return refuse('tools_not_live', 'some tools have no handler yet', [...toolsNotLive].sort());
  if (mode === 'team') {
    const waiting = packs.flatMap((p) => packEvents(p)).filter((e) => !context.liveEvents.includes(e));
    if (waiting.length > 0) return refuse('events_not_live', 'some duties wait on events that are not raised yet', [...new Set(waiting)].sort());
  }
  for (const pack of packs) {
    if (!packReadiness(pack, context).assignable) return refuse('pack_planned', `${pack.name} cannot be switched on yet`);
  }

  const connected = input.isTargetConnected ? await input.isTargetConnected(companyId, connection.target) : false;
  if (connected !== true) {
    return refuse('target_not_connected', 'connect the plugin, app or connector for this company first');
  }

  const agents: CreateAgentInput[] = [];
  for (const roleId of assistantRoles) {
    agents.push(agentFor(companyId, assistantAgentId(roleId), ASSISTANT_ROSTER_TEAM, context.getRole(roleId) as PackRole, ASSISTANT_MAX_AUTONOMY));
  }
  const teams: TeamInput[] = [];
  const duties: PlannedDuty[] = [];
  const limits: Partial<Record<TeamId, TeamLimits>> = {};
  for (const [teamId, members] of scope) {
    const team = teamDefs.get(teamId) as FunctionalTeam;
    const rosterTeam = rosterTeamId(teamId);
    for (const roleId of [team.coordinator, ...members]) {
      agents.push(agentFor(companyId, teamAgentId(teamId, roleId), rosterTeam, context.getRole(roleId) as PackRole, 'predictive'));
    }
    teams.push({
      id: rosterTeam,
      name: team.name,
      members: [{ roleId: team.coordinator, coordinator: true }, ...members.map((roleId) => ({ roleId }))],
    });
    limits[teamId] = {
      maxRunsPerDay: team.limits?.maxRunsPerDay ?? DEFAULT_MAX_RUNS_PER_DAY,
      runBudget: { ...(team.limits?.runBudget ?? DEFAULT_RUN_BUDGET) },
    };
  }
  // A duty runs once, on the first switched-on team (in the fixed team order) that its role works on.
  for (const pack of packs) {
    for (const entry of pack.roles) {
      const owner = TEAM_IDS.find((t) => entry.teams.includes(t) && scope.has(t));
      if (!owner) continue;
      for (const duty of entry.duties ?? []) {
        duties.push({
          key: `${pack.id}:${duty.id}`,
          packId: pack.id,
          dutyId: duty.id,
          teamId: owner,
          roleId: entry.roleId,
          agentId: teamAgentId(owner, entry.roleId),
          trigger: duty.trigger,
          task: duty.task,
          tools: [...(duty.tools ?? [])],
        });
      }
    }
  }

  const contractFeature =
    connection.target.kind === 'wordpress_plugin' && connection.target.contract === 'tzfd-ai/1'
      ? mode === 'team' ? 'agent.run' : 'assistant.turn'
      : null;

  return {
    ok: true,
    plan: {
      connectionId: connection.id,
      connectionVersion: connection.version,
      companyId,
      mode,
      packIds: packs.map((p) => p.id),
      agents,
      teams,
      duties,
      contractFeature,
      limits,
    },
  };
}

export type ApplyResult =
  | { ok: true; created: string[]; existing: string[] }
  | { ok: false; reason: 'agent_conflict' | 'roster_refused'; message: string; created: string[] };

/**
 * Puts the plan's agents on the roster. Checks every agent id first: an id already used by another role is a
 * conflict and nothing is created. An agent that is already there for the same role is left as it is, so applying
 * the same plan twice, or a second connection that feeds the same team, is safe.
 */
export async function applyAssignment(plan: AssignmentPlan, roster: AgentRosterPort): Promise<ApplyResult> {
  const existing: string[] = [];
  const toCreate: CreateAgentInput[] = [];
  for (const agent of plan.agents) {
    const current: RosterAgent | undefined = await roster.getAgent(plan.companyId, agent.agentId);
    if (!current) {
      toCreate.push(agent);
    } else if (current.status === 'retired') {
      return { ok: false, reason: 'agent_conflict', message: `agent ${agent.agentId} was retired and cannot be reused`, created: [] };
    } else if (current.roleId === agent.roleId) {
      existing.push(agent.agentId);
    } else {
      return { ok: false, reason: 'agent_conflict', message: `agent ${agent.agentId} already exists for another role`, created: [] };
    }
  }
  const created: string[] = [];
  for (const agent of toCreate) {
    const result = await roster.createAgent(agent);
    if (result.ok !== true) {
      const message = (result as { message?: unknown }).message;
      return { ok: false, reason: 'roster_refused', message: `${agent.agentId}: ${String(message)}`, created };
    }
    created.push(agent.agentId);
  }
  return { ok: true, created, existing };
}
