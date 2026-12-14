/**
 * Read side of the AI workforce: the five teams, the capability packs and the plugin connections, with lookups,
 * whole-catalogue validation and readiness for a catalogue page.
 */
import { PLUGIN_CONNECTIONS } from './connections/index.ts';
import { CAPABILITY_PACKS } from './packs/index.ts';
import { FUNCTIONAL_TEAMS } from './teams/index.ts';
import type {
  CapabilityPack,
  FunctionalTeam,
  PackContext,
  PackReadiness,
  PackTarget,
  PluginConnection,
  TeamId,
  WorkforceCatalogue,
} from './types.ts';
import { packReadiness, teamMemberIds, validateWorkforceCatalogue } from './validate.ts';

export const WORKFORCE_CATALOGUE: WorkforceCatalogue = Object.freeze({
  packs: CAPABILITY_PACKS,
  teams: FUNCTIONAL_TEAMS,
  connections: PLUGIN_CONNECTIONS,
});

export function listCapabilityPacks(catalogue: WorkforceCatalogue = WORKFORCE_CATALOGUE): readonly CapabilityPack[] {
  return catalogue.packs;
}

export function getCapabilityPack(id: string, catalogue: WorkforceCatalogue = WORKFORCE_CATALOGUE): CapabilityPack | undefined {
  return catalogue.packs.find((pack) => pack.id === id);
}

export function getFunctionalTeam(id: string, catalogue: WorkforceCatalogue = WORKFORCE_CATALOGUE): FunctionalTeam | undefined {
  return catalogue.teams.find((team) => team.id === id);
}

export function getPluginConnection(id: string, catalogue: WorkforceCatalogue = WORKFORCE_CATALOGUE): PluginConnection | undefined {
  return catalogue.connections.find((connection) => connection.id === id);
}

function sameTarget(a: PackTarget, b: PackTarget): boolean {
  if (a.kind === 'wordpress_plugin' && b.kind === 'wordpress_plugin') return a.slug === b.slug;
  if (a.kind === 'app' && b.kind === 'app') return a.appId === b.appId;
  if (a.kind === 'connector' && b.kind === 'connector') return a.connectorId === b.connectorId;
  return false;
}

/** Connections for one WordPress plugin, app or connector. */
export function connectionsForTarget(target: PackTarget, catalogue: WorkforceCatalogue = WORKFORCE_CATALOGUE): PluginConnection[] {
  return catalogue.connections.filter((connection) => sameTarget(connection.target, target));
}

/** The specialists on one team: every pack role placed on it, optionally only from some packs. */
export function teamMembers(teamId: TeamId, packIds?: readonly string[], catalogue: WorkforceCatalogue = WORKFORCE_CATALOGUE): string[] {
  const packs = packIds ? catalogue.packs.filter((p) => packIds.includes(p.id)) : catalogue.packs;
  return teamMemberIds(teamId, packs);
}

/** The packs a team can use: those that list it as a primary team. */
export function packsForTeam(teamId: TeamId, catalogue: WorkforceCatalogue = WORKFORCE_CATALOGUE): CapabilityPack[] {
  return catalogue.packs.filter((pack) => pack.primaryTeams.includes(teamId));
}

export function validateCatalogue(ctx: PackContext, catalogue: WorkforceCatalogue = WORKFORCE_CATALOGUE) {
  return validateWorkforceCatalogue(catalogue, ctx);
}

export function catalogueReadiness(ctx: PackContext, catalogue: WorkforceCatalogue = WORKFORCE_CATALOGUE): PackReadiness[] {
  return catalogue.packs.map((pack) => packReadiness(pack, ctx));
}
