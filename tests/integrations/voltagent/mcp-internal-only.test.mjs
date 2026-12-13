// Owner decision for #383: the MCP server is internal-only at first. Read-only tools first; write tools
// only through the approval gate; Gate G5 security review before anything wider.
// This test keeps the registry off every public route until that review changes the decision.
// Run: node --test --experimental-transform-types tests/integrations/voltagent/mcp-internal-only.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readVoltAgentFlags } from '../../../server/integrations/voltagent/flags.ts';

const SERVER = new URL('../../../server/', import.meta.url).pathname;
const MCP_DIR = join(SERVER, 'integrations', 'voltagent', 'mcp');

function sourceFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== 'node_modules') sourceFiles(path, out);
    } else if (/\.(ts|tsx|js|mjs)$/.test(name)) {
      out.push(path);
    }
  }
  return out;
}

test('the MCP flag is off unless set to exactly "true"', () => {
  assert.equal(readVoltAgentFlags({}).mcpEnabled, false);
  assert.equal(readVoltAgentFlags({ VOLTAGENT_MCP_ENABLED: '1' }).mcpEnabled, false);
  assert.equal(readVoltAgentFlags({ VOLTAGENT_MCP_ENABLED: 'true' }).mcpEnabled, true);
});

test('no server code outside the MCP module builds the registry or mounts an MCP path', () => {
  const offenders = [];
  for (const file of sourceFiles(SERVER)) {
    if (file.startsWith(MCP_DIR)) continue;
    const text = readFileSync(file, 'utf8');
    if (/createMcpRegistry|voltagent\/mcp\//.test(text)) offenders.push(`${file}: imports the MCP registry`);
    if (/["'`]\/(api\/)?mcp(\/|["'`])/.test(text)) offenders.push(`${file}: names an /mcp route`);
  }
  assert.deepEqual(offenders, [], 'the MCP server is internal-only until Gate G5 passes (#383)');
});

test('the route allowlist has no MCP entry', () => {
  const allowlist = readFileSync(join(SERVER, '..', 'tests', 'security', 'route-auth-allowlist.json'), 'utf8');
  assert.equal(/\/mcp\b/i.test(allowlist), false);
});
