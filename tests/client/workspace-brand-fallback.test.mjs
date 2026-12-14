import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../../client/src/' + path, import.meta.url), 'utf8');

test('all four mobile workspace headers keep custom logos and show the platform name otherwise', () => {
  const app = read('App.tsx');
  const headers = [...app.matchAll(/\{currentLogo \? \(([\s\S]*?)\n\s*\)\}/g)];
  assert.equal(headers.length, 4);
  for (const header of headers) {
    assert.match(header[1], /src=\{currentLogo\}/);
    assert.match(header[1], /alt=\{branding.app_name\}/);
    assert.match(header[1], /title=\{branding.app_name\}>\{branding.app_name\}/);
  }
  assert.doesNotMatch(app, /<Zap className="h-6 w-6 text-primary"/);
});

test('every sidebar preserves configured assets and renders accessible text or initials otherwise', () => {
  for (const name of ['app-sidebar', 'TeamMemberSidebar', 'AdminTeamMemberSidebar']) {
    const source = read('components/' + name + '.tsx');
    assert.match(source, /\{showLogo \? \([\s\S]*?src=\{currentLogo!\}[\s\S]*?\) : \([\s\S]*?title=\{branding.app_name\}>\{branding.app_name\}/, name);
    assert.match(source, /\{showFavicon \? \([\s\S]*?src=\{branding.favicon_url!\}[\s\S]*?\) : \([\s\S]*?role="img" aria-label=\{branding.app_name\}[\s\S]*?Array.from\(branding.app_name.trim\(\)\)/, name);
  }
});
