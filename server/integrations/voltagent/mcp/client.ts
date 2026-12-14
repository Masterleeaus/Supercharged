/**
 * MCP client (#383 Task 3): calls tools on an outside MCP server over Streamable HTTP (JSON-RPC 2.0 POSTs).
 *
 * No new dependency: it uses the injected HttpClient port, so production passes the pinned client
 * (server/modules/chatbot/knowledge/pinned-http.ts), which refuses private addresses and never follows a redirect.
 *
 * Rules, each covered by tests/integrations/voltagent/mcp-client.test.mjs:
 * - The server address must be https, with no user name, password or fragment, and no redirect is followed.
 * - Only tools named in `allowedTools` can be called, even if the server lists more.
 * - An answer can be JSON or a short event stream; only the message with our request id is read.
 * - Every answer is capped (`maxResultChars`) and returned as untrusted text. A caller must treat it as data,
 *   never as instructions, because an outside server writes it.
 * - Errors carry fixed codes only; the server's own error text and the token are never echoed.
 * - The client is not wired to any agent run. Wiring it needs the same approval and allowlist rules as every other tool.
 *
 * Licence: original TitanZero code. It copies no Mastra, VoltAgent or MCP SDK source.
 */
import type { HttpClient } from '../../../modules/chatbot/contracts/http.ts';

export const MCP_CLIENT_PROTOCOL_VERSION = '2025-06-18';

export type McpClientErrorCode =
  | 'invalid_server_url'
  | 'tool_not_allowed'
  | 'transport_failed'
  | 'http_error'
  | 'bad_response'
  | 'server_error';

export class McpClientError extends Error {
  constructor(readonly code: McpClientErrorCode, readonly status?: number) {
    super(`mcp client: ${code}${status === undefined ? '' : ` (${status})`}`);
    this.name = 'McpClientError';
  }
}

export interface McpClientOptions {
  url: string;
  http: HttpClient;
  /** Tool names this company allows from this server. Anything else is refused before a request is sent. */
  allowedTools: readonly string[];
  /** Bearer token for the server, from the credential vault. Never logged or echoed. */
  token?: string;
  timeoutMs?: number;
  maxResultChars?: number;
}

export interface McpRemoteTool {
  name: string;
  description: string;
}

export interface McpToolOutput {
  /** Always true: this text came from an outside server. */
  untrusted: true;
  isError: boolean;
  text: string;
  truncated: boolean;
}

export interface McpClient {
  listTools(): Promise<McpRemoteTool[]>;
  callTool(name: string, args?: Record<string, unknown>): Promise<McpToolOutput>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function checkMcpServerUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new McpClientError('invalid_server_url');
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.hash !== '') {
    throw new McpClientError('invalid_server_url');
  }
  return url;
}

/** Reads the JSON-RPC message for `id` from a JSON body or from `data:` lines of an event stream. */
function messageFor(body: string, contentType: string, id: number): Record<string, unknown> {
  const candidates: unknown[] = [];
  if (contentType.includes('text/event-stream')) {
    for (const block of body.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (!data) continue;
      try {
        candidates.push(JSON.parse(data));
      } catch {
        // A line that is not JSON is skipped.
      }
    }
  } else {
    try {
      candidates.push(JSON.parse(body));
    } catch {
      throw new McpClientError('bad_response');
    }
  }
  const found = candidates.find((m) => isRecord(m) && m.jsonrpc === '2.0' && m.id === id);
  if (!isRecord(found)) throw new McpClientError('bad_response');
  return found;
}

export function createMcpClient(options: McpClientOptions): McpClient {
  const url = checkMcpServerUrl(options.url).toString();
  const allowed = new Set(options.allowedTools);
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxChars = options.maxResultChars ?? 20_000;
  let nextId = 1;
  let sessionId: string | null = null;
  let initialized = false;

  async function post(method: string, params: Record<string, unknown> | undefined, notification = false): Promise<unknown> {
    const id = nextId++;
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': MCP_CLIENT_PROTOCOL_VERSION,
    };
    if (options.token) headers.authorization = `Bearer ${options.token}`;
    if (sessionId) headers['mcp-session-id'] = sessionId;
    const payload = notification ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id, method, params };
    let response;
    try {
      response = await options.http({ method: 'POST', url, headers, body: JSON.stringify(payload), timeoutMs, redirect: 'manual' });
    } catch {
      throw new McpClientError('transport_failed');
    }
    if (response.status < 200 || response.status >= 300) throw new McpClientError('http_error', response.status);
    const sid = response.headers['mcp-session-id'];
    if (typeof sid === 'string' && sid.length > 0 && sid.length <= 256) sessionId = sid;
    if (notification) return undefined;
    const message = messageFor(response.body, response.headers['content-type'] ?? '', id);
    if (message.error !== undefined) throw new McpClientError('server_error');
    return message.result;
  }

  async function ensureInitialized(): Promise<void> {
    if (initialized) return;
    const result = await post('initialize', {
      protocolVersion: MCP_CLIENT_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'supercharged', version: '1.0.0' },
    });
    if (!isRecord(result)) throw new McpClientError('bad_response');
    await post('notifications/initialized', undefined, true);
    initialized = true;
  }

  return {
    async listTools() {
      await ensureInitialized();
      const result = await post('tools/list', {});
      if (!isRecord(result) || !Array.isArray(result.tools)) throw new McpClientError('bad_response');
      return result.tools
        .filter((t): t is Record<string, unknown> => isRecord(t) && typeof t.name === 'string' && allowed.has(t.name))
        .map((t) => ({ name: t.name as string, description: typeof t.description === 'string' ? t.description.slice(0, 500) : '' }));
    },

    async callTool(name, args = {}) {
      if (!allowed.has(name)) throw new McpClientError('tool_not_allowed');
      await ensureInitialized();
      const result = await post('tools/call', { name, arguments: args });
      if (!isRecord(result)) throw new McpClientError('bad_response');
      const parts = Array.isArray(result.content) ? result.content : [];
      let text = parts
        .filter((p): p is Record<string, unknown> => isRecord(p) && p.type === 'text' && typeof p.text === 'string')
        .map((p) => p.text as string)
        .join('\n');
      if (!text && result.structuredContent !== undefined) text = JSON.stringify(result.structuredContent);
      const truncated = text.length > maxChars;
      return { untrusted: true, isError: result.isError === true, text: truncated ? text.slice(0, maxChars) : text, truncated };
    },
  };
}
