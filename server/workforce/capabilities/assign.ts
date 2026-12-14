/**
 * Turning a pack into agents for one company.
 *
 * planAssignment checks everything first and returns a plan, or one refusal with a plain reason. It never writes.
 * applyAssignment puts the plan's agents on the company's roster through the existing roster port (roster.ts), so a
 * pack builds on the same agents, autonomy caps and channel checks as every other workforce agent.
 *
 * Fail closed: a planned pack, a tool with no handler, a duty waiting on an event that is not raised yet, or a
 * WordPress site that is not paired all refuse the assignment. Nothing is half switched on.
 */
import type { AgentRosterPort, CreateAgentInput, RosterAgent } from '../roster.ts';
import type { TeamInput } from '../runtime/team.ts';
import { ASSISTANT_MAX_AUTONOMY, AUTONOMY_ORDER, type AssignmentMode, type CapabilityPack, type DutyTrigger, type PackContext, type PackRole } from './types.ts';
import { packReadiness, validateCapabilityPack } from './validate.ts';

export type AssignRefusal =
  | 'company_required'
  | 'mode_invalid'
  | 'invalid_pack'
  | 'pack_planned'
  | 'mode_not_in_pack'
  | 'tools_not_live'
  | 'events_not_live'
  | 'target_not_connected';

export interface PlannedDuty {
  dutyId: string;
  roleId: string;
  agentId: string;
  trigger: DutyTrigger;
  task: string;
  tools: readonly string[];
}

export interface AssignmentPlan {
  packId: string;
  packVersion: string;
  companyId: string;
  mode: AssignmentMode;
  /** Roster team id shared by every agent of this pack in this company. */
  teamId: string;
  /** Agents to put on the roster. The Assistant first, then the coordinator, then members. */
  agents: CreateAgentInput[];
  /** The Team for runs that start with the coordinator (null for an Assistant only). */
  team: TeamInput | null;
  /** Proactive work, one entry per duty. Empty for an Assistant only. */
  duties: PlannedDuty[];
  /** For a WordPress plugin on the Front Desk contract: the feature the site calls. */
  contractFeature: 'assistant.turn' | 'agent.run' | null;
  limits: { maxRunsPerDay: number; runBudget: { maxTokens: number; maxToolCalls: number } };
}

export type PlanResult =
  | { ok: true; plan: AssignmentPlan }
  | { ok: false; reason: AssignRefusal; message: string; details?: string[] };

export interface PlanInput {
  pack: CapabilityPack;
  mode: unknown;
  companyId: unknown;
  context: PackContext;
  /**
   * True when the company has connected the target: a paired WordPress site, an installed app, an enabled connector.
   * Required. When it is not supplied the assignment is refused, never allowed.
   */
  isTargetConnected?: (companyId: string, target: CapabilityPack['target']) => boolean | Promise<boolean>;
}

export const DEFAULT_MAX_RUNS_PER_DAY = 24;
export const DEFAULT_RUN_BUDGET = Object.freeze({ maxTokens: 20_000, maxToolCalls: 12 });

/** Stable roster agent id for one role inside one pack. */
export function packAgentId(packId: string, roleId: string): string {
  return `${packId}--${roleId}`;
}

export function packTeamId(packId: string): string {
  return `pack-${packId}`;
}

function capAutonomy(autonomy: string | undefined, cap: string): string {
  const rank = (level: string | undefined) => (AUTONOMY_ORDER as readonly string[]).indexOf(level ?? 'assist');
  const own = rank(autonomy) < 0 ? 0 : rank(autonomy);
  return AUTONOMY_ORDER[Math.min(own, rank(cap))];
}

function agentFor(companyId: string, packId: string, teamId: string, role: PackRole, autonomyCap?: string): CreateAgentInput {
  const autonomy = autonomyCap ? capAutonomy(role.autonomy, autonomyCap) : capAutonomy(role.autonomy, 'predictive');
  return {
    companyId,
    roleId: role.id,
    agentId: packAgentId(packId, role.id),
    teamId,
    channels: [...(role.channels ?? [])] as CreateAgentInput['channels'],
    autonomy: autonomy as CreateAgentInput['autonomy'],
  };
}

export async function planAssignment(input: PlanInput): Promise<PlanResult> {
  const { pack, context } = input;
  const rawCompany: unknown = input.companyId;
  if (typeof rawCompany !== 'string' || rawCompany.trim() === '') {
    return { ok: false, reason: 'company_required', message: 'a company is required' };
  }
  const companyId: string = rawCompany;
  const rawMode: unknown = input.mode;
  if (rawMode !== 'assistant' && rawMode !== 'team') {
    return { ok: false, reason: 'mode_invalid', message: 'mode must be "assistant" or "team"' };
  }
  const mode: AssignmentMode = rawMode;

  const validation = validateCapabilityPack(pack, context);
  if (!validation.ok) {
    return { ok: false, reason: 'invalid_pack', message: 'the pack is not valid', details: validation.errors.map((e) => `${e.path}: ${e.message}`) };
  }
  if (pack.releaseState !== 'available') {
    return { ok: false, reason: 'pack_planned', message: `${pack.name} is planned and cannot be switched on yet` };
  }
  if ((mode === 'assistant' && !pack.assistant) || (mode === 'team' && !pack.team)) {
    return { ok: false, reason: 'mode_not_in_pack', message: `${pack.name} has no ${mode === 'team' ? 'Agent Team' : 'Assistant'}` };
  }

  // An Agent Team includes the Assistant when the pack has one.
  const readiness = packReadiness(pack, context);
  const needsAssistant = Boolean(pack.assistant);
  if ((needsAssistant && !readiness.modes.assistant) || (mode === 'team' && !readiness.modes.team)) {
    if (readiness.toolsNotLive.length > 0) {
      return { ok: false, reason: 'tools_not_live', message: 'some tools have no handler yet', details: readiness.toolsNotLive };
    }
    return { ok: false, reason: 'events_not_live', message: 'some duties wait on events that are not raised yet', details: readiness.eventsNotLive };
  }

  const connected = input.isTargetConnected ? await input.isTargetConnected(companyId, pack.target) : false;
  if (connected !== true) {
    return { ok: false, reason: 'target_not_connected', message: 'connect the plugin, app or connector for this company first' };
  }

  const teamId = packTeamId(pack.id);
  const agents: CreateAgentInput[] = [];
  const seen = new Set<string>();
  const add = (roleId: string, cap?: string) => {
    if (seen.has(roleId)) return;
    seen.add(roleId);
    agents.push(agentFor(companyId, pack.id, teamId, context.getRole(roleId) as PackRole, cap));
  };
  if (pack.assistant) add(pack.assistant.roleId, ASSISTANT_MAX_AUTONOMY);

  let team: TeamInput | null = null;
  const duties: PlannedDuty[] = [];
  if (mode === 'team' && pack.team) {
    add(pack.team.coordinator);
    for (const member of pack.team.members) add(member.roleId);
    team = {
      id: teamId,
      name: pack.name,
      members: [
        { roleId: pack.team.coordinator, coordinator: true },
        ...pack.team.members.map((member) => ({ roleId: member.roleId })),
      ],
    };
    for (const member of pack.team.members) {
      for (const duty of member.duties ?? []) {
        duties.push({
          dutyId: duty.id,
          roleId: member.roleId,
          agentId: packAgentId(pack.id, member.roleId),
          trigger: duty.trigger,
          task: duty.task,
          tools: [...(duty.tools ?? [])],
        });
      }
    }
  }

  const contractFeature =
    pack.target.kind === 'wordpress_plugin' && pack.target.contract === 'tzfd-ai/1'
      ? mode === 'team' ? 'agent.run' : 'assistant.turn'
      : null;

  return {
    ok: true,
    plan: {
      packId: pack.id,
      packVersion: pack.version,
      companyId,
      mode,
      teamId,
      agents,
      team,
      duties,
      contractFeature,
      limits: {
        maxRunsPerDay: pack.team?.limits?.maxRunsPerDay ?? DEFAULT_MAX_RUNS_PER_DAY,
        runBudget: { ...(pack.team?.limits?.runBudget ?? DEFAULT_RUN_BUDGET) },
      },
    },
  };
}

export type ApplyResult =
  | { ok: true; created: string[]; existing: string[] }
  | { ok: false; reason: 'agent_conflict' | 'roster_refused'; message: string; created: string[] };

/**
 * Puts the plan's agents on the roster. Checks every agent id first: an id already used by another role is a
 * conflict and nothing is created. An agent that is already there for the same role is left as it is, so applying
 * the same plan twice is safe.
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
