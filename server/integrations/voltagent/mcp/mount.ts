/**
 * Mounts the internal MCP route (#383 Task 2) when VOLTAGENT_MCP_ENABLED is exactly "true". Off by default.
 * Read tools only: write tools stay unregistered, and any future one still needs an approved, unexpired,
 * single-use approval for `mcp:<tool>` (read-tools.ts createApprovalCheck).
 *
 * Licence: original TitanZero code. It copies no Mastra or VoltAgent source.
 */
import type { Express } from 'express';
import { readVoltAgentFlags } from '../flags.ts';
import { createMcpRegistry } from './tools.ts';
import { createApprovalCheck, createReadTools, type ApprovalRecords, type ReadToolSources } from './read-tools.ts';
import { createMcpRouter, type McpRouteGuards } from './route.ts';

export interface InternalMcpOptions {
  sources: ReadToolSources;
  approvals?: ApprovalRecords;
  env?: NodeJS.ProcessEnv;
}

/** Returns true when the route was mounted. */
export function mountInternalMcp(app: Pick<Express, 'use'>, options: InternalMcpOptions, guards: McpRouteGuards): boolean {
  if (!readVoltAgentFlags(options.env ?? process.env).mcpEnabled) return false;
  const registry = createMcpRegistry({
    enabled: true,
    tools: createReadTools(options.sources),
    checkApproval: options.approvals ? createApprovalCheck(options.approvals) : undefined,
  });
  app.use(createMcpRouter(registry, guards));
  return true;
}
