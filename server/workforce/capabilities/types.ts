/**
 * The AI workforce in three kinds of plain data (issue 489, unified Supercharged workspace, 14 December 2026):
 *
 * - Five functional Agent Teams (teams/): Sales, Customer Service, Growth, Operations and Finance Administration.
 *   Each is a coordinator role. Its members come from the capability packs, so a new pack extends the teams.
 * - Nine capability packs (packs/): Workspace & Customers, Scheduling & Enquiries, Quotes & Pricing, Invoices &
 *   Payments, Jobs & Operations, Marketing & Promotions, Social Media, Teams & Payroll, and Finance. A pack groups
 *   the specialist roles for one business domain, says which team each role works on, which role answers as the
 *   reactive Assistant, and what each role does on its own (on a schedule or when a business event arrives).
 * - Plugin connections (connections/): a WordPress plugin, app or connector and the packs it brings. Assigning
 *   the Assistant or one or more teams to a connection switches those packs on for one company.
 *
 * None of these carry prompts, tools, prices, company data or secrets. Catalogue roles stay the single source of
 * what an agent may do. There is one runtime for all of it (server/workforce/runtime); no pack, team or plugin
 * gets its own AI engine. Smart Tasks (fixed, mostly rule-based routines, issue 613) are separate.
 *
 * Plain-language guide: docs/CAPABILITY_PACKS.md. Generator: scripts/new-plugin-connection.mjs.
 *
 * This file has no imports so the data modules and their tests run without installed packages.
 */

export const PACK_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export const DUTY_ID_PATTERN = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/;
/** WordPress plugin slugs: lowercase letters, digits and hyphens, as on wordpress.org. */
export const WP_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The five functional Agent Teams. Fixed by the owner's direction in issue 489. */
export const TEAM_IDS = ['sales', 'customer-service', 'growth', 'operations', 'finance-admin'] as const;
export type TeamId = (typeof TEAM_IDS)[number];

/**
 * The Supercharged module that owns a pack's records (#615: Sorted, Scheduled and Skilled become modules of the one
 * Supercharged app, and Central is retired). Agents read and ask for changes through that module's API; they never
 * write its tables directly.
 * - platform: companies, customers' conversations, communications, marketing and AI work.
 * - business-management: customers, quotes, jobs, invoices, payment status and staff (Sorted is the donor and stays
 *   the authority until its migration is accepted).
 * - scheduling: services, availability, bookings and calendars (Scheduled is the donor, as above).
 * - workforce-capability: learning, assessments and verified competencies (Skilled is the donor, as above).
 */
export const RECORD_OWNERS = ['platform', 'business-management', 'scheduling', 'workforce-capability'] as const;
export type RecordOwner = (typeof RECORD_OWNERS)[number];

export const WORKLOADS = ['light', 'standard', 'heavy'] as const;
export type Workload = (typeof WORKLOADS)[number];

/**
 * planned: shown in the catalogue but cannot be switched on. available: can be switched on, and validation then
 * requires every tool the pack uses to have a real handler and every event it waits on to be raised.
 */
export const RELEASE_STATES = ['planned', 'available'] as const;
export type ReleaseState = (typeof RELEASE_STATES)[number];

export const ASSIGNMENT_MODES = ['assistant', 'team'] as const;
export type AssignmentMode = (typeof ASSIGNMENT_MODES)[number];

/** Highest autonomy an Assistant may run at. Assistants answer people; they never act unprompted. */
export const ASSISTANT_MAX_AUTONOMY = 'suggest';
export const AUTONOMY_ORDER = ['assist', 'suggest', 'auto', 'predictive'] as const;
export type AutonomyLevel = (typeof AUTONOMY_ORDER)[number];

/**
 * Shortest gap between two scheduled runs of one duty. Teams are event and goal driven, not polling loops
 * (issue 489 efficiency rules), so a schedule may fire at most once an hour.
 */
export const MIN_SCHEDULE_MINUTES = 60;
/** Hard ceiling for a team's maxRunsPerDay, so one team cannot burn a company's whole budget. */
export const MAX_RUNS_PER_DAY_CEILING = 200;

/** What a plugin connection is attached to. */
export type PackTarget =
  | {
      kind: 'wordpress_plugin';
      /** The plugin's slug, e.g. "titan-zero-scheduling-enquiries-manager" or "woocommerce". */
      slug: string;
      /**
       * Set when the plugin talks to Supercharged over the Front Desk AI contract (tzfd-ai/1). The Assistant then
       * answers through the "assistant.turn" feature and the teams through "agent.run", and the site must be paired.
       * Leave it out for a plugin that is reached another way (for example through a connector).
       */
      contract?: 'tzfd-ai/1';
    }
  | {
      kind: 'app';
      /** Any app id in kebab case, e.g. "supercharged" or "jobber". */
      appId: string;
    }
  | {
      kind: 'connector';
      /** A connector id from server/connectors (e.g. "jobber", "servicem8", "web-form"). */
      connectorId: string;
    };

/** A duty runs on a schedule. `every` is "1h", "1d" or "7d"; `at` is an optional local "HH:MM" for whole days. */
export interface ScheduleTrigger {
  type: 'schedule';
  every: string;
  at?: string;
}

/** A duty runs when a bridge event arrives (server/connectors/bridge/events.ts). */
export interface EventTrigger {
  type: 'event';
  event: string;
}

export type DutyTrigger = ScheduleTrigger | EventTrigger;

/** Something a specialist does on its own. The task is plain text handed to the run; it is never a prompt override. */
export interface Duty {
  id: string;
  trigger: DutyTrigger;
  /** One or two sentences: what to check and what to produce (a draft, a staff task, a flag). 10 to 300 characters. */
  task: string;
  /** Optional: the tools this duty expects to use. Each must be one of the role's tools. */
  tools?: readonly string[];
}

/** One specialist role inside a capability pack. */
export interface PackRoleEntry {
  roleId: string;
  /** The functional teams this role works on. Each must be one of the pack's primaryTeams. */
  teams: readonly TeamId[];
  /** Proactive work. A role with no duties only works when its team lead delegates to it. */
  duties?: readonly Duty[];
}

/** One of the nine reusable capability domains. */
export interface CapabilityPack {
  id: string;
  /** Semver-like "1.0.0". Bump when the roles, duties or teams change. */
  version: string;
  name: string;
  /** One or two sentences for the catalogue page. 20 to 400 characters. */
  description: string;
  /** The system that owns the records this pack works with. */
  recordOwner: RecordOwner;
  /** The teams that use this pack, from the mapping table in issue 489. */
  primaryTeams: readonly TeamId[];
  workload: Workload;
  releaseState: ReleaseState;
  /** The role that answers questions about this domain when a person asks. Capped at "suggest". */
  assistant?: { roleId: string };
  /** The specialist roles. Planned packs may have none yet. */
  roles: readonly PackRoleEntry[];
  /** Optional: issue numbers or notes that track what the pack still needs. Plain text only. */
  notes?: readonly string[];
}

/** One of the five functional Agent Teams. */
export interface FunctionalTeam {
  id: TeamId;
  version: string;
  name: string;
  description: string;
  /** Role that receives the team's work and delegates it. Its members are the pack roles placed on this team. */
  coordinator: string;
  limits?: {
    /** Most proactive runs this team may start for one company in one day. Defaults to 24. */
    maxRunsPerDay?: number;
    /** Token and tool-call budget for each proactive run. */
    runBudget?: { maxTokens: number; maxToolCalls: number };
  };
}

/** A WordPress plugin, app or connector and the capability packs it brings. */
export interface PluginConnection {
  id: string;
  version: string;
  name: string;
  description: string;
  target: PackTarget;
  /** Ids of the capability packs this plugin or app works with. */
  capabilities: readonly string[];
  releaseState: ReleaseState;
  notes?: readonly string[];
}

/** Everything the workforce ships, in one place. */
export interface WorkforceCatalogue {
  packs: readonly CapabilityPack[];
  teams: readonly FunctionalTeam[];
  connections: readonly PluginConnection[];
}

/** The parts of a catalogue role the workforce data needs. Real roles are adapted to this; tests pass plain objects. */
export interface PackRole {
  id: string;
  tools: readonly string[];
  handoffTo?: readonly string[];
  autonomy?: string;
  channels?: readonly string[];
  toolRisk?: Readonly<Record<string, string>>;
  toolAccess?: Readonly<Record<string, string>>;
}

/** live: has a real handler. not_implemented: declared but the handler refuses. undeclared: no role declares it. */
export type ToolStatus = 'live' | 'not_implemented' | 'undeclared';

/** Everything validation needs from the outside, injected so the validator stays pure. */
export interface PackContext {
  getRole(roleId: string): PackRole | undefined;
  toolStatus(toolId: string): ToolStatus;
  /** All bridge events a duty may name. */
  events: readonly string[];
  /** Events Supercharged raises today. A duty on another event is valid but waits. */
  liveEvents: readonly string[];
  /** Front Desk contract feature scopes (contract.ts FEATURE_SCOPES). Used for wordpress_plugin targets with a contract. */
  contractFeatures?: Readonly<Record<string, readonly string[]>>;
}

export interface PackIssue {
  path: string;
  message: string;
}

export interface PackValidation {
  ok: boolean;
  errors: PackIssue[];
  /** Valid but worth knowing: a tool with no handler yet, an event that is not raised yet, a pack with no roles yet. */
  warnings: PackIssue[];
}

/** Why a pack cannot be switched on yet, in plain words. */
export interface PackReadiness {
  packId: string;
  assignable: boolean;
  blockers: string[];
  toolsNotLive: string[];
  eventsNotLive: string[];
}
