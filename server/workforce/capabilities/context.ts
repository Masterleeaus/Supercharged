/**
 * Builds the PackContext from the real catalogue, bridge events and Front Desk contract.
 *
 * Tool status is passed in (see tool-status.ts), because working it out loads every handler group and so needs
 * the installed packages. Everything here is plain data.
 */
import { BRIDGE_EVENTS, LIVE_BRIDGE_EVENTS } from '../../connectors/bridge/events.ts';
import { FEATURE_SCOPES } from '../../infrastructure/front-desk/contract.ts';
import type { PackContext, PackRole, ToolStatus } from './types.ts';

/** Anything shaped like a catalogue role. RoleDefinition from the catalogue loader fits. */
export interface RoleLike {
  id: string;
  tools: readonly string[];
  handoffTo?: readonly string[];
  autonomy?: string;
  channels?: readonly string[];
  toolRisk?: Readonly<Record<string, string>>;
  toolAccess?: Readonly<Record<string, string>>;
}

export function createPackContext(input: {
  roles: ReadonlyMap<string, RoleLike> | readonly RoleLike[];
  toolStatus: (toolId: string) => ToolStatus;
}): PackContext {
  const map = new Map<string, PackRole>();
  const list = Array.isArray(input.roles) ? input.roles : [...(input.roles as ReadonlyMap<string, RoleLike>).values()];
  for (const role of list as readonly RoleLike[]) {
    map.set(role.id, {
      id: role.id,
      tools: [...role.tools],
      handoffTo: [...(role.handoffTo ?? [])],
      autonomy: role.autonomy,
      channels: [...(role.channels ?? [])],
      toolRisk: role.toolRisk ? { ...role.toolRisk } : undefined,
      toolAccess: role.toolAccess ? { ...role.toolAccess } : undefined,
    });
  }
  return {
    getRole: (roleId) => map.get(roleId),
    toolStatus: input.toolStatus,
    events: [...BRIDGE_EVENTS],
    liveEvents: [...LIVE_BRIDGE_EVENTS],
    contractFeatures: FEATURE_SCOPES,
  };
}

/** Tool status from two sets: tools any role declares, and tools with a real handler. */
export function toolStatusFrom(declared: ReadonlySet<string>, bound: ReadonlySet<string>): (toolId: string) => ToolStatus {
  return (toolId) => (!declared.has(toolId) ? 'undeclared' : bound.has(toolId) ? 'live' : 'not_implemented');
}
