// Owner decision for #383: the MCP server is internal-only at first. Read-only tools first; write tools
// only through the approval gate; Gate G5 security review before anything wider.
// This test keeps the registry off every public route. The one internal mount (#383 Task 2) is in
// server/routes/core/workforce-comms-routes.ts, through mcp/mount.ts, which checks the flag and passes the
// authenticate, admin and company-scope guards on the route itself.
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

const MOUNT_FILE = join(SERVER, 'routes', 'core', 'workforce-comms-routes.ts');

test('no server code outside the MCP module builds the registry or mounts an MCP path', () => {
  const offenders = [];
  for (const file of sourceFiles(SERVER)) {
    if (file.startsWith(MCP_DIR)) continue;
    const text = readFileSync(file, 'utf8');
    if (file === MOUNT_FILE) {
      // The one allowed mount: it may import mount.ts and nothing else from the MCP module.
      const imports = text.match(/voltagent\/mcp\/[A-Za-z0-9_-]+\.ts/g) ?? [];
      if (imports.some((i) => i !== 'voltagent/mcp/mount.ts')) offenders.push(`${file}: imports more than mount.ts`);
      if (/createMcpRegistry/.test(text)) offenders.push(`${file}: builds the MCP registry itself`);
      continue;
    }
    if (/createMcpRegistry|voltagent\/mcp\//.test(text)) offenders.push(`${file}: imports the MCP registry`);
    if (/["'`]\/(api\/)?mcp(\/|["'`])/.test(text)) offenders.push(`${file}: names an /mcp route`);
  }
  assert.deepEqual(offenders, [], 'the MCP server is internal-only until Gate G5 passes (#383)');
});

test('the route allowlist has no MCP entry', () => {
  const allowlist = readFileSync(join(SERVER, '..', 'tests', 'security', 'route-auth-allowlist.json'), 'utf8');
  assert.equal(/\/mcp\b/i.test(allowlist), false);
});

test('the internal route passes all three guards on the route itself and is off unless the flag is set', () => {
  const route = readFileSync(join(MCP_DIR, 'route.ts'), 'utf8');
  assert.match(route, /router\.post\(MCP_ROUTE_PATH, guards\.authenticate, guards\.requireAdmin, guards\.requireCompanyScope,/);
  assert.match(route, /MCP_ROUTE_PATH = '\/api\/internal\/mcp'/);
  const mount = readFileSync(join(MCP_DIR, 'mount.ts'), 'utf8');
  assert.match(mount, /if \(!readVoltAgentFlags\([^)]*\)\.mcpEnabled\) return false;/);
});
