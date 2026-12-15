/**
 * The three MVP Agent Teams (issue 489, owner decision 14 December 2026): Sales, Operations and Finance
 * Administration. Growth and Customer Service stay after MVP (#637).
 *
 * This file is the plan the MVP team work is checked against. It says:
 * - which proactive duties from the capability packs run in MVP, team by team;
 * - which tools those duties need, and the canonical Supercharged record each tool must read or write;
 * - how each tool is bound today (canonical table, a legacy table, or nothing);
 * - when a duty is ready: every tool has a live handler, reads the canonical record, and has passed a
 *   tenant-pinned check on PostgreSQL.
 *
 * It switches nothing on and claims nothing is live. Readiness is worked out from facts passed in by the caller
 * (tool status and the tools whose tenant-pinned check passed), so the result stays honest as handlers land.
 * Duties on these three teams that are not listed here are deferred, and a test lists them so that a new duty
 * forces a decision.
 *
 * Type-only imports, so the plan and its checks run without installed packages.
 */
import type { CapabilityPack, TeamId, ToolStatus } from './types.ts';

export const MVP_TEAM_IDS = ['sales', 'operations', 'finance-admin'] as const satisfies readonly TeamId[];
export type MvpTeamId = (typeof MVP_TEAM_IDS)[number];

/** One proactive duty that runs in MVP, by its place in the capability packs. */
export interface MvpDuty {
  team: MvpTeamId;
  packId: string;
  roleId: string;
  dutyId: string;
  /** Must match the duty's tools in the pack exactly. */
  tools: readonly string[];
}

export const MVP_TEAM_DUTIES: readonly MvpDuty[] = Object.freeze([
  // Sales: quotes that need an answer.
  { team: 'sales', packId: 'quotes-pricing', roleId: 'quote-follow-up', dutyId: 'quiet-quote-follow-up', tools: ['estimates.list', 'customer_messages.draft'] },
  { team: 'sales', packId: 'scheduling-enquiries', roleId: 'front-desk-quote-intake', dutyId: 'morning-quote-review', tools: ['estimates.list', 'customer_messages.draft', 'staff_tasks.create'] },
  // Operations: bookings, jobs and staff exceptions.
  { team: 'operations', packId: 'jobs-operations', roleId: 'field-daily-schedule-brief', dutyId: 'morning-schedule-brief', tools: ['project_visits.list', 'work_orders.list', 'users.list'] },
  { team: 'operations', packId: 'scheduling-enquiries', roleId: 'front-desk-booking-coordinator', dutyId: 'new-booking-check', tools: ['booking_requests.get', 'availability.read', 'customer_messages.draft'] },
  { team: 'operations', packId: 'scheduling-enquiries', roleId: 'front-desk-booking-coordinator', dutyId: 'stale-booking-sweep', tools: ['booking_requests.list', 'staff_tasks.create'] },
  // Finance Administration: invoice and payment status. No money is moved by an agent.
  { team: 'finance-admin', packId: 'invoices-payments', roleId: 'payment-reminder', dutyId: 'overdue-reminders', tools: ['invoices.list', 'customer_messages.draft'] },
  { team: 'finance-admin', packId: 'invoices-payments', roleId: 'payment-reconciliation-check', dutyId: 'weekly-reconciliation', tools: ['invoices.list', 'payments.list', 'staff_tasks.create'] },
].map((duty) => Object.freeze({ ...duty, tools: Object.freeze([...duty.tools]) })) as MvpDuty[]);

/**
 * canonical: the handler uses the canonical Supercharged table.
 * legacy: the handler uses an older table that the canonical workflow does not write.
 * none: no handler reads a canonical source yet.
 */
export const TOOL_BINDINGS = ['canonical', 'legacy', 'none'] as const;
export type ToolBinding = (typeof TOOL_BINDINGS)[number];

export interface MvpToolSource {
  /** read: lists or gets records. draft: staged by the registry for a person to approve, never sent. task: raises a staff task. */
  kind: 'read' | 'draft' | 'task';
  /** The canonical record the tool must use in MVP. */
  canonical: string;
  binding: ToolBinding;
  /** What the handler uses today, in plain words. */
  current: string;
}

/** Every tool an MVP duty needs. Checked against the plan: no tool may be missing or unused. */
export const MVP_TOOL_SOURCES: Readonly<Record<string, MvpToolSource>> = Object.freeze({
  'estimates.list': { kind: 'read', canonical: 'estimates', binding: 'canonical', current: 'estimates table (group-01)' },
  'customer_messages.draft': { kind: 'draft', canonical: 'staged draft for approval; nothing is sent', binding: 'canonical', current: 'registry draft staging (group-01)' },
  'staff_tasks.create': { kind: 'task', canonical: 'staff_tasks', binding: 'canonical', current: 'staff_tasks table (group-04)' },
  'work_orders.list': { kind: 'read', canonical: 'work_orders', binding: 'canonical', current: 'work_orders table (group-04)' },
  'project_visits.list': { kind: 'read', canonical: 'visits', binding: 'canonical', current: 'visits table (group-02)' },
  'users.list': { kind: 'read', canonical: 'user_company_memberships joined to active users', binding: 'canonical', current: 'workforce_list_staff lookup over active memberships, tenant-pinned (migration 0062)' },
  'booking_requests.list': { kind: 'read', canonical: 'chatbot_appointments', binding: 'canonical', current: 'chatbot_appointments through the canonical booking read store, tenant-pinned' },
  'booking_requests.get': { kind: 'read', canonical: 'chatbot_appointments', binding: 'canonical', current: 'chatbot_appointments through the canonical booking read store, tenant-pinned' },
  'availability.read': { kind: 'read', canonical: 'native booking availability (#630, #688)', binding: 'canonical', current: 'booking service free slots for one calendar-local day, tenant-pinned (canonical-availability-read)' },
  'invoices.list': { kind: 'read', canonical: 'service_invoices', binding: 'canonical', current: 'service_invoices through the canonical finance read store, tenant-pinned (#835)' },
  'payments.list': { kind: 'read', canonical: 'service_invoice_payments', binding: 'canonical', current: 'service_invoice_payments through the canonical finance read store, tenant-pinned (#835)' },
} satisfies Record<string, MvpToolSource>);

const dutyKey = (d: { packId: string; roleId: string; dutyId: string }): string => `${d.packId}/${d.roleId}/${d.dutyId}`;
const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const isMvpTeam = (team: string): team is MvpTeamId => (MVP_TEAM_IDS as readonly string[]).includes(team);

/** Errors in the plan against the real packs. An empty list means the plan matches. */
export function validateMvpTeamPlan(
  packs: readonly CapabilityPack[],
  duties: readonly MvpDuty[] = MVP_TEAM_DUTIES,
  sources: Readonly<Record<string, MvpToolSource>> = MVP_TOOL_SOURCES,
): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  const used = new Set<string>();
  for (const duty of duties) {
    const key = dutyKey(duty);
    if (seen.has(key)) errors.push(`${key}: listed twice`);
    seen.add(key);
    if (!isMvpTeam(duty.team)) errors.push(`${key}: team ${duty.team} is not an MVP team`);
    const pack = packs.find((p) => p.id === duty.packId);
    const role = pack?.roles.find((r) => r.roleId === duty.roleId);
    const found = role?.duties?.find((d) => d.id === duty.dutyId);
    if (!pack || !role || !found) {
      errors.push(`${key}: no such duty in the capability packs`);
      continue;
    }
    if (!role.teams.includes(duty.team)) errors.push(`${key}: role does not work on team ${duty.team}`);
    if (!sameList(found.tools ?? [], duty.tools)) errors.push(`${key}: tools differ from the pack (${(found.tools ?? []).join(', ')})`);
    for (const tool of duty.tools) {
      used.add(tool);
      if (!Object.hasOwn(sources, tool)) errors.push(`${key}: tool ${tool} has no canonical source`);
    }
  }
  for (const tool of Object.keys(sources)) {
    if (!used.has(tool)) errors.push(`source ${tool}: no MVP duty uses it`);
    if (!(TOOL_BINDINGS as readonly string[]).includes(sources[tool].binding)) errors.push(`source ${tool}: unknown binding`);
  }
  for (const team of MVP_TEAM_IDS) {
    if (!duties.some((d) => d.team === team)) errors.push(`team ${team}: no MVP duty`);
  }
  return errors;
}

/** Duties of roles on the MVP teams that the plan leaves out, as "pack/role/duty (team)". Sorted. */
export function deferredMvpTeamDuties(packs: readonly CapabilityPack[], duties: readonly MvpDuty[] = MVP_TEAM_DUTIES): string[] {
  const planned = new Set(duties.map((d) => `${dutyKey(d)}|${d.team}`));
  const out: string[] = [];
  for (const pack of packs) {
    for (const role of pack.roles) {
      for (const team of role.teams) {
        if (!isMvpTeam(team)) continue;
        for (const duty of role.duties ?? []) {
          const key = dutyKey({ packId: pack.id, roleId: role.roleId, dutyId: duty.id });
          if (!planned.has(`${key}|${team}`)) out.push(`${key} (${team})`);
        }
      }
    }
  }
  return out.sort();
}

export type ToolBlocker = 'no_live_handler' | 'legacy_source' | 'no_source' | 'tenant_check_pending';

export interface DutyReadiness {
  key: string;
  team: MvpTeamId;
  ready: boolean;
  blockers: readonly { tool: string; reasons: readonly ToolBlocker[] }[];
}

export interface MvpTeamReadiness {
  teams: readonly { team: MvpTeamId; ready: boolean; duties: readonly DutyReadiness[] }[];
  /** Tools that block at least one MVP duty, sorted, with their reasons. This is the handler work left. */
  toolsToFinish: readonly { tool: string; reasons: readonly ToolBlocker[] }[];
}

/**
 * Readiness of the three MVP teams. statusOf gives each tool's handler status (see tool-status.ts). tenantChecked
 * holds the tools whose canonical handler has passed a tenant-pinned PostgreSQL check. A team is ready only when
 * every one of its MVP duties is ready.
 */
export function mvpTeamReadiness(
  statusOf: (toolId: string) => ToolStatus,
  tenantChecked: ReadonlySet<string>,
  duties: readonly MvpDuty[] = MVP_TEAM_DUTIES,
  sources: Readonly<Record<string, MvpToolSource>> = MVP_TOOL_SOURCES,
): MvpTeamReadiness {
  const reasonsFor = (tool: string): ToolBlocker[] => {
    const reasons: ToolBlocker[] = [];
    if (statusOf(tool) !== 'live') reasons.push('no_live_handler');
    const source = Object.hasOwn(sources, tool) ? sources[tool] : undefined;
    if (!source || source.binding === 'none') reasons.push('no_source');
    else if (source.binding === 'legacy') reasons.push('legacy_source');
    if (!tenantChecked.has(tool)) reasons.push('tenant_check_pending');
    return reasons;
  };
  const toolReasons = new Map<string, ToolBlocker[]>();
  const teams = MVP_TEAM_IDS.map((team) => {
    const teamDuties = duties.filter((d) => d.team === team).map((d): DutyReadiness => {
      const blockers = d.tools
        .map((tool) => ({ tool, reasons: reasonsFor(tool) }))
        .filter((b) => b.reasons.length > 0);
      for (const b of blockers) toolReasons.set(b.tool, b.reasons);
      return Object.freeze({ key: dutyKey(d), team, ready: blockers.length === 0, blockers: Object.freeze(blockers) });
    });
    return Object.freeze({ team, ready: teamDuties.length > 0 && teamDuties.every((d) => d.ready), duties: Object.freeze(teamDuties) });
  });
  const toolsToFinish = [...toolReasons.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([tool, reasons]) => Object.freeze({ tool, reasons: Object.freeze(reasons) }));
  return Object.freeze({ teams: Object.freeze(teams), toolsToFinish: Object.freeze(toolsToFinish) });
}
