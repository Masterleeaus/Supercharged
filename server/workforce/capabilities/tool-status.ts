/**
 * Which declared tools have a real handler. Same rule as tests/workforce/tool-handler-map.test.mjs: a tool is live
 * only when a handler group binds it and does not list it as not implemented. Loads every handler group, so it
 * needs the installed packages; call it once at start-up.
 */
import { createReadToolSpecs } from '../tools/read-handlers.ts';
import { createGroup00ToolDefinitions, GROUP00_NOT_IMPLEMENTED_IDS } from '../tools/handlers/group-00.ts';
import { GROUP01_TOOL_IDS, GROUP01_NOT_IMPLEMENTED_IDS } from '../tools/handlers/group-01.ts';
import { GROUP_02_TOOL_IDS, GROUP_02_NOT_IMPLEMENTED_IDS } from '../tools/handlers/group-02.ts';
import { GROUP03_TOOL_IDS, GROUP03_NOT_IMPLEMENTED_IDS } from '../tools/handlers/group-03.ts';
import { createGroup04ToolDefinitions, GROUP04_NOT_IMPLEMENTED } from '../tools/handlers/group-04.ts';
import { GROUP_MISSING_TOOL_IDS } from '../tools/handlers/group-missing.ts';

/** Tool ids with a real handler. No store calls are made: specs are only built, never run. */
export function boundToolIds(): Set<string> {
  const stubStore = new Proxy({}, { get: () => async () => [] }) as Parameters<typeof createReadToolSpecs>[0];
  return new Set<string>([
    ...createReadToolSpecs(stubStore).map((spec) => spec.id),
    ...createGroup00ToolDefinitions().map((def) => def.id).filter((id) => !(GROUP00_NOT_IMPLEMENTED_IDS as ReadonlySet<string>).has(id)),
    ...(GROUP01_TOOL_IDS as readonly string[]).filter((id) => !(GROUP01_NOT_IMPLEMENTED_IDS as ReadonlySet<string>).has(id)),
    ...(GROUP_02_TOOL_IDS as readonly string[]).filter((id) => !(GROUP_02_NOT_IMPLEMENTED_IDS as readonly string[]).includes(id)),
    ...GROUP03_TOOL_IDS.filter((id) => !(GROUP03_NOT_IMPLEMENTED_IDS as ReadonlySet<string>).has(id)),
    ...createGroup04ToolDefinitions().map((def) => def.id).filter((id) => !(GROUP04_NOT_IMPLEMENTED as readonly string[]).includes(id)),
    ...GROUP_MISSING_TOOL_IDS,
  ]);
}
