/**
 * Internal MCP route (#383 Task 2). One POST path that speaks MCP's JSON-RPC 2.0 for the signed-in company's
 * admins. It is internal, not public: every call runs authenticate, admin role and company scope, and the route
 * is mounted only when VOLTAGENT_MCP_ENABLED is exactly "true" (mount.ts). No public allowlist entry exists.
 *
 * Supported methods: initialize, notifications/initialized, ping, tools/list and tools/call. Answers are plain
 * JSON (no streaming). A batch (an array) is refused. A tool failure returns the registry's fixed message, never
 * the handler's own text. The company always comes from the verified session (res.locals.companyId), never
 * from the request.
 *
 * Licence: original TitanZero code. It copies no Mastra or VoltAgent source.
 */
import { Router, type Request, type RequestHandler, type Response } from 'express';
import type { McpRegistry } from './tools.ts';

export const MCP_ROUTE_PATH = '/api/internal/mcp';
export const MCP_PROTOCOL_VERSION = '2025-06-18';

export interface McpRouteGuards {
  authenticate: RequestHandler;
  requireAdmin: RequestHandler;
  requireCompanyScope: RequestHandler;
}

/** What each read tool says about itself in tools/list. A registered tool with no entry gets an empty object schema. */
const TOOL_INFO: Record<string, { description: string; inputSchema: Record<string, unknown> }> = {
  'approvals.pending': {
    description: 'Pending approvals for this company: id, action, urgency, created and expiry times. Never the approval parameters.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false },
  },
  'connectors.health': {
    description: 'Health of each connector for this company: state, last success, error and dead-letter counts, token expiry.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  'workforce.agents': {
    description: 'The agents on this company roster: role, team, status, autonomy and channels.',
    inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false },
  },
};

type RpcId = string | number | null;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function rpcError(res: Response, id: RpcId, code: number, message: string, status = 200): void {
  res.status(status).json({ jsonrpc: '2.0', id, error: { code, message } });
}

function rpcResult(res: Response, id: RpcId, result: unknown): void {
  res.json({ jsonrpc: '2.0', id, result });
}

function companyOf(res: Response): string | null {
  const id = (res.locals as { companyId?: unknown }).companyId;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

export function createMcpRouter(registry: McpRegistry, guards: McpRouteGuards): Router {
  const router = Router();

  router.post(MCP_ROUTE_PATH, guards.authenticate, guards.requireAdmin, guards.requireCompanyScope, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!registry.enabled) {
      res.status(404).json({ error: 'not_found' });
      return;
    }
    const body: unknown = req.body;
    if (Array.isArray(body)) return rpcError(res, null, -32600, 'batch requests are not supported', 400);
    if (!isRecord(body) || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
      return rpcError(res, null, -32600, 'invalid request', 400);
    }
    const hasId = Object.prototype.hasOwnProperty.call(body, 'id');
    const rawId = body.id;
    if (hasId && !(typeof rawId === 'string' || typeof rawId === 'number' || rawId === null)) {
      return rpcError(res, null, -32600, 'invalid request id', 400);
    }
    const id: RpcId = hasId ? (rawId as RpcId) : null;
    const params = body.params === undefined ? {} : body.params;
    if (!isRecord(params)) return rpcError(res, id, -32602, 'params must be an object');

    const companyId = companyOf(res);
    if (!companyId) return rpcError(res, id, -32600, 'company required', 403);

    // A notification (no id) gets no answer body.
    if (!hasId) {
      res.status(202).end();
      return;
    }

    switch (body.method) {
      case 'initialize':
        return rpcResult(res, id, {
          protocolVersion: MCP_PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'supercharged-internal', version: '1.0.0' },
        });
      case 'ping':
        return rpcResult(res, id, {});
      case 'tools/list':
        return rpcResult(res, id, {
          tools: registry.list().map((tool) => ({
            name: tool.name,
            description: TOOL_INFO[tool.name]?.description ?? `${tool.kind} tool`,
            inputSchema: TOOL_INFO[tool.name]?.inputSchema ?? { type: 'object' },
            annotations: { readOnlyHint: tool.kind === 'read' },
          })),
        });
      case 'tools/call': {
        if (typeof params.name !== 'string') return rpcError(res, id, -32602, 'name is required');
        const args = params.arguments === undefined ? {} : params.arguments;
        if (!isRecord(args)) return rpcError(res, id, -32602, 'arguments must be an object');
        const approvalId = typeof params.approvalId === 'string' ? params.approvalId : null;
        const outcome = await registry.call({ companyId, tool: params.name, params: args, approvalId });
        if (outcome.ok === true) {
          return rpcResult(res, id, {
            content: [{ type: 'text', text: JSON.stringify(outcome.result) }],
            structuredContent: { result: outcome.result },
            isError: false,
          });
        }
        if (outcome.code === 'unknown_tool') return rpcError(res, id, -32602, outcome.message);
        return rpcResult(res, id, { content: [{ type: 'text', text: outcome.message }], isError: true });
      }
      default:
        return rpcError(res, id, -32601, 'method not found');
    }
  });

  return router;
}
