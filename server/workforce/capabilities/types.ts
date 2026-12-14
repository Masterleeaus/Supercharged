/**
 * Capability packs: the one data format for giving any WordPress plugin, app or connector an AI Assistant
 * (one agent) or an Agent Team (a coordinator and members with proactive duties).
 *
 * A pack is pure data, like a role file. It names catalogue roles; it never carries prompts, tools, prices,
 * company data or secrets. Roles stay the single source of what an agent may do. A pack only groups roles,
 * says which one answers as the Assistant, which one leads the Team, and what each member does on its own
 * (on a schedule or when a bridge event arrives).
 *
 * Plain-language guide: docs/CAPABILITY_PACKS.md. Generator: scripts/new-capability-pack.mjs.
 *
 * This file has no imports so the pack modules and their tests run without installed packages.
 */

export const PACK_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export const DUTY_ID_PATTERN = /^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/;
/** WordPress plugin slugs: lowercase letters, digits and hyphens, as on wordpress.org. */
export const WP_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const WORKLOADS = ['light', 'standard', 'heavy'] as const;
export type Workload = (typeof WORKLOADS)[number];

/**
 * planned: shown in the catalogue but cannot be assigned. available: can be assigned, and validation then
 * requires every tool the pack uses to have a real handler.
 */
export const RELEASE_STATES = ['planned', 'available'] as const;
export type ReleaseState = (typeof RELEASE_STATES)[number];

export const ASSIGNMENT_MODES = ['assistant', 'team'] as const;
export type AssignmentMode = (typeof ASSIGNMENT_MODES)[number];

/** Highest autonomy an Assistant may run at. Assistants answer people; they never act unprompted. */
export const ASSISTANT_MAX_AUTONOMY = 'suggest';
export const AUTONOMY_ORDER = ['assist', 'suggest', 'auto', 'predictive'] as const;
export type AutonomyLevel = (typeof AUTONOMY_ORDER)[number];

/** Shortest gap between two scheduled runs of one duty. Stops a pack from spinning a model every minute. */
export const MIN_SCHEDULE_MINUTES = 15;
/** Hard ceiling for limits.maxRunsPerDay, so one pack cannot burn a company's whole budget. */
export const MAX_RUNS_PER_DAY_CEILING = 200;

/** What the pack is attached to. */
export type PackTarget =
  | {
      kind: 'wordpress_plugin';
      /** The plugin's slug, e.g. "titan-zero-front-desk" or "woocommerce". */
      slug: string;
      /**
       * Set when the plugin talks to Supercharged over the Front Desk AI contract (tzfd-ai/1). The Assistant then
       * answers through the "assistant.turn" feature and the Team through "agent.run", and the site must be paired.
       * Leave it out for a plugin that is reached another way (for example through a connector).
       */
      contract?: 'tzfd-ai/1';
    }
  | {
      kind: 'app';
      /** Any app id in kebab case, e.g. "supercharged", "sorted", "front-desk". */
      appId: string;
    }
  | {
      kind: 'connector';
      /** A connector id from server/connectors (e.g. "jobber", "servicem8", "web-form"). */
      connectorId: string;
    };

/** A duty runs on a schedule. `every` is "15m", "2h", "1d" or "7d"; `at` is an optional local "HH:MM" for daily or weekly duties. */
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

/** Something a Team member does on its own. The task is plain text handed to the run; it is never a prompt override. */
export interface Duty {
  id: string;
  trigger: DutyTrigger;
  /** One or two sentences: what to check and what to produce (a draft, a staff task, a flag). 10 to 300 characters. */
  task: string;
  /** Optional: the tools this duty expects to use. Each must be one of the member role's tools. */
  tools?: readonly string[];
}

export interface TeamMember {
  roleId: string;
  /** Proactive work. A member with no duties only works when the coordinator delegates to it. */
  duties?: readonly Duty[];
}

export interface TeamSpec {
  /** Role that receives the work first and delegates to the members. */
  coordinator: string;
  members: readonly TeamMember[];
  limits?: {
    /** Most proactive runs this team may start for one company in one day. Defaults to 24. */
    maxRunsPerDay?: number;
    /** Token and tool-call budget for each proactive run. */
    runBudget?: { maxTokens: number; maxToolCalls: number };
  };
}

export interface CapabilityPack {
  id: string;
  /** Semver-like "1.0.0". Bump when the roles, duties or target change. */
  version: string;
  name: string;
  /** One or two sentences for the catalogue page. 20 to 400 characters. */
  description: string;
  target: PackTarget;
  workload: Workload;
  releaseState: ReleaseState;
  /** The single agent that answers questions inside the target. */
  assistant?: { roleId: string };
  /** The coordinated set of agents that also work proactively. */
  team?: TeamSpec;
  /** Optional: issue numbers or notes that track what the pack still needs. Plain text only. */
  notes?: readonly string[];
}

/** The parts of a catalogue role a pack needs. Real roles are adapted to this; tests pass plain objects. */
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
  /** Valid but worth knowing: a tool with no handler yet, an event that is not raised yet, a member the coordinator cannot reach. */
  warnings: PackIssue[];
}

/** Why a pack cannot be switched on yet, in plain words. */
export interface PackReadiness {
  packId: string;
  assignable: boolean;
  modes: { assistant: boolean; team: boolean };
  blockers: string[];
  toolsNotLive: string[];
  eventsNotLive: string[];
}
