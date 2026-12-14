import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const provider = read('client/src/components/BrandingProvider.tsx');
const html = read('client/index.html');
const login = read('client/src/pages/LoginPage.tsx');
const normalizerSource = provider.match(/function normalizePlatformName\([^]*?\r?\n\}/)?.[0];
assert.ok(normalizerSource, 'platform name normalizer must exist');
const normalize = runInNewContext(stripTypeScriptTypes(normalizerSource) + '\nnormalizePlatformName');
const bootstrap = [...html.matchAll(/<script>([^]*?)<\/script>/g)]
  .map(match => match[1]).find(script => script.includes('agentlabs-branding:v3'));
assert.ok(bootstrap, 'pre-React cache bootstrap must exist');

function initialTitle(name, { tagline = '', age = 0 } = {}) {
  const now = 1735689600000;
  const document = { title: 'Supercharged', getElementById: () => null };
  const localStorage = { getItem: key => key === 'agentlabs-branding:v3'
    ? JSON.stringify({ timestamp: now - age, data: { app_name: name, app_tagline: tagline } }) : null };
  runInNewContext(bootstrap, { document, localStorage, Date: { now: () => now } });
  return document.title;
}

test('only the exact retired platform label and blank/invalid API labels normalize', () => {
  for (const value of ['AgentLabs', ' AGENTLABS ', '', '  ', null, 42, undefined]) {
    assert.equal(normalize(value), 'Supercharged');
  }
  for (const value of ['Supercharged', 'My Business', 'AgentLabs Consulting']) {
    assert.equal(normalize(value), value);
  }
});

test('cached title and provider agree for valid platform labels and taglines', () => {
  for (const name of ['AgentLabs', ' AGENTLABS ', 'Supercharged', 'My Business', 'AgentLabs Consulting', '']) {
    assert.equal(initialTitle(name, { tagline: 'Workspace' }), normalize(name) + ' - Workspace');
  }
});

test('expired, future-dated and malformed cache cannot restore old title', () => {
  assert.equal(initialTitle('AgentLabs', { age: 86400001 }), 'Supercharged');
  assert.equal(initialTitle('Old Brand', { age: -1 }), 'Supercharged');
  assert.equal(initialTitle(null, { tagline: 'Old' }), 'Supercharged');
});

test('provider applies normalization to both API and cached data without renaming the storage key', () => {
  assert.match(provider, /app_name: normalizePlatformName\(parsed\.data\.app_name\)/);
  assert.match(provider, /app_name: normalizePlatformName\(data\.app_name\)/);
  assert.match(provider, /const CACHE_KEY = "agentlabs-branding:v3"/);
});

test('primary login renders the configured platform name when either logo is absent', () => {
  assert.match(login, /branding\.logo_url_dark \|\| currentLogo\) \? \(/);
  assert.match(login, /<span className="text-2xl font-semibold text-white">\{branding\.app_name\}<\/span>/);
  assert.match(login, /currentLogo \? \(/);
  assert.match(login, /<span className="text-xl font-semibold">\{branding\.app_name\}<\/span>/);
});

test('valid cached favicon survives an invalid cached platform name', () => {
  const now = 1735689600000;
  const favicon = { href: '/favicon.png' };
  const document = { title: 'Supercharged', getElementById: id => id === 'dynamic-favicon' ? favicon : null };
  const localStorage = { getItem: () => JSON.stringify({ timestamp: now, data: { app_name: null, app_tagline: 'Old', favicon_url: '/custom.png' } }) };
  runInNewContext(bootstrap, { document, localStorage, Date: { now: () => now } });
  assert.equal(document.title, 'Supercharged');
  assert.equal(favicon.href, '/custom.png');
});
