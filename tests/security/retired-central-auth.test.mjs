// #473 / #632: protect the native-auth boundary after removal of Central sign-in.
// This is a targeted source regression, not a deployment or staging audit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const entrypoints = [
  '.env.example', 'package.json', 'server/index.ts', 'server/routes.ts',
  'server/routes/core/public-auth-routes.ts', 'server/middleware/auth.ts',
  'client/src/pages/LoginPage.tsx', 'client/src/pages/Login.tsx',
  'client/src/pages/Settings.tsx', 'Dockerfile', 'deploy.sh',
  'start-production.sh', 'ecosystem.config.cjs',
];
const retiredPaths = [
  'server/infrastructure/central-sso', 'server/infrastructure/central-oidc',
  'server/infrastructure/central-link', 'server/routes/core/central-sso-routes.ts',
  'client/src/components/settings/TitanCentralConnect.tsx',
  'scripts/central-link-request.mjs', '.github/workflows/central-oidc-adapter.yml',
];
const retiredPatterns = [
  /\b(?:CENTRAL_SSO_ENABLED|CENTRAL_OIDC_[A-Z_]+|CENTRAL_API_BASE_URL|CENTRAL_LINK_SIGNING_[A-Z_]+|TITAN_OIDC_RESOURCE)\b/,
  /\/api\/auth\/central\b|\/auth\/titan\/desk\/callback\b|auth\.titanzero\.io\/oidc\b/i,
  /\b(?:mountCentralSso|TitanCentralConnect)\b|central-sso-routes|central-oidc\/|central-link\/|central-sso\//i,
  /@logto\/|["']logto["']/i,
];

function checkRetiredAuth(read, exists) {
  const failures = [];
  for (const path of retiredPaths) {
    if (exists(path)) failures.push(path + ': retired auth path exists');
  }
  for (const path of entrypoints) {
    // Read every required entrypoint; missing files require explicit review.
    const body = read(path);
    for (const [index, line] of body.split(/\r?\n/).entries()) {
      if (retiredPatterns.some(pattern => pattern.test(line))) {
        failures.push(path + ':' + (index + 1) + ': retired auth reference');
      }
    }
  }
  return failures;
}

test('retirement guard catches old configuration, routes, mounts, SDK and paths', () => {
  const fixture = new Map([
    ['.env.example', 'CENTRAL_SSO_ENABLED=true'],
    ['server/routes.ts', 'mountCentralSso(app)'],
    ['client/src/pages/LoginPage.tsx', 'fetch("/api/auth/central/status")'],
    ['package.json', '{"dependencies":{"@logto/node":"1"}}'],
    ['server/infrastructure/central-oidc', ''],
  ]);
  const failures = checkRetiredAuth(path => fixture.get(path) ?? '', path => fixture.has(path));
  assert.equal(failures.length, 5);
  for (const path of fixture.keys()) {
    assert.ok(failures.some(failure => failure.startsWith(path + ':')), path);
  }
});

test('retirement guard permits native auth and unrelated Central time and plugin compatibility', () => {
  const fixture = new Map([
    ['server/routes.ts', 'registerFrontDeskRoutes(app)'],
    ['client/src/pages/Settings.tsx', 'Central Time (US & Canada)'],
    ['.env.example', '# Central sign-in was removed'],
    ['server/routes/core/front-desk-routes.ts', 'TZSEM_CENTRAL_SITE_SECRET'],
    ['migrations/0039_drop_central_signin.sql', 'historical migration'],
  ]);
  assert.deepEqual(checkRetiredAuth(path => fixture.get(path) ?? '', path => fixture.has(path)), []);
});

test('active native-auth entrypoints do not reintroduce retired Central sign-in', () => {
  assert.deepEqual(checkRetiredAuth(
    path => readFileSync(join(root, path), 'utf8'),
    path => existsSync(join(root, path)),
  ), []);
});
