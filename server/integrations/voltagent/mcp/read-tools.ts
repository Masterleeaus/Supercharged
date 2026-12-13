/**
 * Read-only MCP tools (#383 Task 1) and the approval check for write tools (#383 Task 4).
 *
 * Owner decision (docs/working/owner-decisions.md, #383): internal-only at first, read-only tools first, write
 * tools only through the approval gate, Gate G5 security review before anything wider. So this module defines
 * three read tools and no write tool, and nothing mounts them on a route yet.
 *
 * The read set is deliberately narrow. It returns operational status only, never customer records, message
 * bodies, approval parameters or credentials:
 *   - approvals.pending  : pending approvals for the company (id, action, urgency, created, expires)
 *   - connectors.health  : connected app health (state, last success, error and dead-letter counts, expiry)
 *   - workforce.agents   : agents on the roster (id, role, team, status, autonomy, channels)
 *
 * Every handler gets the company from the registry call, which takes it from the verified session; params can
 * never choose the company. Each data source is a port, so the handlers stay tenant-scoped by construction.
 *
 * Licence: original TitanZero code. It copies no Mastra or VoltAgent source.
 */
import type { McpRegistryOptions, McpToolDefinition } from './tools.ts';

export const MCP_READ_TOOL_NAMES = ['approvals.pending', 'connectors.health', 'workforce.agents'] as const;

const MAX_ROWS = 100;

export interface PendingApprovalSource {
  listPending(companyId: string, limit: number): Promise<
    Array<{ id: string; action: string; urgency: string; createdAt: Date | string; expiresAt: Date | string }>
  >;
}

export interface ConnectorHealthSource {
  list(companyId: string): Promise<
    Array<{
      connectorId: string;
      displayName: string;
      state: string;
      lastSuccessAt: string | null;
      errorCount: number;
      deadLetterCount: number;
      tokenExpiresAt: string | null;
    }>
  >;
}

export interface AgentRosterSource {
  listAgents(companyId: string): Promise<
    ReadonlyArray<{
      agentId: string;
      roleId: string;
      teamId: string | null;
      status: string;
      autonomy: string;
      channels: readonly string[];
    }>
  >;
}

export interface ReadToolSources {
  approvals?: PendingApprovalSource;
  connectors?: ConnectorHealthSource;
  roster?: AgentRosterSource;
}

const iso = (value: Date | string): string => (value instanceof Date ? value.toISOString() : new Date(value).toISOString());

function limitOf(params: Record<string, unknown>): number {
  const raw = params.limit;
  if (raw === undefined) return 25;
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1) throw new Error('limit must be a positive whole number');
  return Math.min(raw, MAX_ROWS);
}

/** Builds the read tools for the sources that are available. A missing source means that tool is not offered. */
export function createReadTools(sources: ReadToolSources): McpToolDefinition[] {
  const tools: McpToolDefinition[] = [];
  const { approvals, connectors, roster } = sources;

  if (approvals) {
    tools.push({
      name: 'approvals.pending',
      kind: 'read',
      async handler(params, companyId) {
        const rows = await approvals.listPending(companyId, limitOf(params));
        // Fixed fields only. Approval params can hold customer data, so they are never returned here.
        return rows.slice(0, MAX_ROWS).map((r) => ({
          id: r.id,
          action: r.action,
          urgency: r.urgency,
          createdAt: iso(r.createdAt),
          expiresAt: iso(r.expiresAt),
        }));
      },
    });
  }

  if (connectors) {
    tools.push({
      name: 'connectors.health',
      kind: 'read',
      async handler(_params, companyId) {
        const rows = await connectors.list(companyId);
        return rows.slice(0, MAX_ROWS).map((r) => ({
          connectorId: r.connectorId,
          displayName: r.displayName,
          state: r.state,
          lastSuccessAt: r.lastSuccessAt,
          errorCount: r.errorCount,
          deadLetterCount: r.deadLetterCount,
          tokenExpiresAt: r.tokenExpiresAt,
        }));
      },
    });
  }

  if (roster) {
    tools.push({
      name: 'workforce.agents',
      kind: 'read',
      async handler(params, companyId) {
        const rows = await roster.listAgents(companyId);
        return rows.slice(0, limitOf(params)).map((a) => ({
          agentId: a.agentId,
          roleId: a.roleId,
          teamId: a.teamId,
          status: a.status,
          autonomy: a.autonomy,
          channels: [...a.channels],
        }));
      },
    });
  }

  return tools;
}

/** The parts of the approvals service the check needs (server/modules/approvals/approval-service.ts). */
export interface ApprovalRecords {
  getApproval(companyId: string, id: string): Promise<{
    action: string;
    status: string;
    paramsSha256: string | null;
    executedAt: Date | null;
    expiresAt: Date;
  } | null>;
  markExecuted(companyId: string, id: string, actorId: string | null): Promise<unknown | null>;
}

/** The approval action name an MCP write tool is approved under. */
export const mcpApprovalAction = (tool: string): string => `mcp:${tool}`;

/**
 * Backs the registry's checkApproval with the real approval records (#383 Task 4). An approval passes only when it
 * belongs to this company, was approved for this exact tool and params hash, has not expired, and has not run.
 * Passing claims it (markExecuted), so one approval covers exactly one call even under parallel attempts.
 */
export function createApprovalCheck(
  records: ApprovalRecords,
  options: { now?: () => Date } = {},
): NonNullable<McpRegistryOptions['checkApproval']> {
  const now = options.now ?? (() => new Date());
  return async (approvalId, companyId, tool, paramsSha256) => {
    if (typeof approvalId !== 'string' || approvalId.length === 0 || approvalId.length > 128) return false;
    let row;
    try {
      row = await records.getApproval(companyId, approvalId);
    } catch {
      return false;
    }
    if (!row) return false;
    if (row.action !== mcpApprovalAction(tool)) return false;
    if (row.status !== 'approved' || row.executedAt !== null) return false;
    if (row.paramsSha256 === null || row.paramsSha256 !== paramsSha256) return false;
    if (row.expiresAt.getTime() <= now().getTime()) return false;
    try {
      return (await records.markExecuted(companyId, approvalId, null)) !== null;
    } catch {
      return false;
    }
  };
}
