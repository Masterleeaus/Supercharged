/**
 * Issue #17: no route file is over about 800 lines.
 * A route file is any .ts file under a `routes` directory in server/, or a server file named
 * routes.ts or *-routes.ts. The limit is 850 lines so that "about 800" holds without churn on
 * files that sit just over 800. Split a file that grows past it by domain, keeping the paths the same.
 * Run: node --test tests/routes/route-file-size.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const MAX_ROUTE_FILE_LINES = 850;

function isRouteFile(rel) {
  if (!rel.endsWith('.ts') || rel.includes('.test.')) return false;
  const parts = rel.split(sep);
  const name = parts[parts.length - 1];
  return parts.slice(0, -1).includes('routes') || name === 'routes.ts' || name.endsWith('-routes.ts');
}

export function listRouteFiles(root = ROOT) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name === 'archive' || name === 'node_modules') continue;
        walk(full);
        continue;
      }
      const rel = relative(root, full);
      if (isRouteFile(rel)) out.push(rel);
    }
  };
  walk(join(root, 'server'));
  return out.sort();
}

const lineCount = (rel) => readFileSync(join(ROOT, rel), 'utf8').split('\n').length;

test('the scan sees the real route files', () => {
  const files = listRouteFiles();
  assert.ok(files.length >= 100, `expected the route tree, found ${files.length} files`);
  for (const rel of ['server/routes.ts', 'server/routes/flow-automation-routes.ts', 'server/modules/widget/public-widget-routes.ts']) {
    assert.ok(files.includes(rel.split('/').join(sep)), `${rel} must be scanned`);
  }
});

test(`no route file is over ${MAX_ROUTE_FILE_LINES} lines`, () => {
  const over = listRouteFiles()
    .map((rel) => ({ rel, lines: lineCount(rel) }))
    .filter((f) => f.lines > MAX_ROUTE_FILE_LINES)
    .map((f) => `${f.rel} (${f.lines} lines)`);
  assert.deepEqual(over, [], `split these route files by domain:\n${over.join('\n')}`);
});

test('each split module is registered by the file it came from', () => {
  const pairs = [
    ['server/routes/analytics-routes.ts', 'registerAnalyticsReportRoutes(router, ctx)'],
    ['server/routes/auth-routes.ts', 'registerAuthAccountRoutes(router, ctx)'],
    ['server/routes/crm-routes.ts', 'registerCrmLeadOpsRoutes(router, { requireAuth, logTeamActivity })'],
    ['server/routes/incoming-connections-routes.ts', 'registerIncomingConnectionDiagnosticsRoutes(router, { companyForRead })'],
    ['server/routes/admin/plans-routes.ts', 'registerPlanSyncRoutes(router, { getStripeClient, getDefaultCurrency })'],
    ['server/modules/widget/public-widget-routes.ts', 'registerWidgetSessionRoutes(router, { getAgentEngineType })'],
    ['server/modules/widget/public-widget-routes.ts', 'registerWidgetSessionToolRoutes(router, { getAgentEngineType })'],
    ['server/engines/payment/gateways/paystack/routes.ts', 'registerPaystackWebhookRoutes(router)'],
    ['server/engines/plivo/routes/plivo-api.ts', 'registerPlivoIncomingConnectionRoutes(router, { requireAuth })'],
  ];
  for (const [rel, call] of pairs) {
    const src = readFileSync(join(ROOT, rel), 'utf8');
    assert.ok(src.includes(call), `${rel} must call ${call}`);
    // The call comes before the router is handed out, so every split route is mounted.
    const exportAt = Math.max(src.lastIndexOf('return router;'), src.lastIndexOf('export default router;'), src.lastIndexOf('export const paystackRouter'));
    if (exportAt >= 0) assert.ok(src.indexOf(call) < exportAt, `${rel} must register before the router is returned`);
  }
});
