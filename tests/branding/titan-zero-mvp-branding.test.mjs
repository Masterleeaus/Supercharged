import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { normalizePlatformAppName, PLATFORM_UI_NAME, PRODUCT_NAME } from "../../shared/brand.ts";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("only default or exact retired platform app names fall forward", () => {
  for (const value of [null, undefined, "", "  ", "AgentLabs", " agentlabs ", "Supercharged", " SUPERCHARGED "]) {
    assert.equal(normalizePlatformAppName(value), PLATFORM_UI_NAME);
  }
  for (const value of ["Acme Cleaning", "Supercharged Cleaning", "AgentLabs Consulting"]) {
    assert.equal(normalizePlatformAppName(value), value);
  }
});

test("primary MVP surfaces use Titan Zero and preserve the legacy storage key", () => {
  const targets = [
    "client/src/pages/Login.tsx",
    "client/src/pages/TwoStepSignIn.tsx",
    "client/src/components/modes/ModeNavigation.tsx",
    "client/src/components/settings/FrontDeskConnections.tsx",
    "client/src/pages/BusinessQuotesPage.tsx",
    "client/src/components/admin/BrandingSettings.tsx",
  ];
  for (const file of targets) {
    const source = read(file);
    assert.doesNotMatch(source, /Supercharged|AgentLabs/i, `${file} must use Titan Zero app branding`);
  }
  const provider = read("client/src/components/BrandingProvider.tsx");
  const html = read("client/index.html");
  assert.match(provider, /normalizePlatformAppName/);
  assert.match(provider, /const CACHE_KEY = "agentlabs-branding:v3"/);
  assert.match(html, /<title>Titan Zero<\/title>/);
  assert.match(html, /agentlabs-branding:v3/);
  assert.match(html, /\^\(agentlabs\|supercharged\)\$/i);
});

test("app chrome uses the UI default without renaming email and integration defaults", () => {
  assert.equal(PLATFORM_UI_NAME, "Titan Zero");
  assert.equal(PRODUCT_NAME, "Supercharged");
  for (const file of ["server/routes/public-routes.ts", "server/routes/admin/branding-routes.ts"]) {
    assert.match(read(file), /PLATFORM_UI_NAME/);
    assert.match(read(file), /normalizePlatformAppName/);
  }
  assert.match(read("server/routes/two-step.ts"), /TOTP_ISSUER = PLATFORM_UI_NAME/);
  assert.ok(read("tests/routes/two-step.test.mjs").includes('issuer=Titan\\+Zero'));
  assert.match(read("client/src/contexts/plugin-registry.tsx"), /__AGENTLABS_PLUGIN_REGISTRY__/);
  assert.match(read("client/src/components/CookieConsentBanner.tsx"), /agentlabs_cookie_consent/);
});
