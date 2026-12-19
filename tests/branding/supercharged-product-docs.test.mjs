import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const admin = read("../../client/src/components/admin/BrandingSettings.tsx");
const readme = read("../../README.md");
const installation = read("../../INSTALLATION.md");
const status = read("../../STATUS.md");

test("the admin branding form displays the active product identity", () => {
  assert.match(admin, /placeholder="Titan Zero"/);
  assert.doesNotMatch(admin, /placeholder="AgentLabs"/);
  assert.match(admin, /apiRequest\("PATCH", "\/api\/admin\/branding", data\)/);
});

test("the root README identifies Titan Zero, the one-app boundary and release evidence", () => {
  assert.match(readme, /^# Titan Zero$/m);
  assert.match(readme, /Titan Zero is one \*\*cleaning-business operating system\*\*/);
  assert.match(readme, /Non-cleaning verticals remain donor material only\./);
  assert.match(readme, /No separate donor application or identity\./);
  assert.match(readme, /source presence is not release certification/i);
  assert.match(readme, /\[Technical MVP\]\(docs\/MVP_SCOPE\.md\)/);
  assert.match(readme, /\[Roadmap #615\]\(https:\/\/github\.com\/Masterleeaus\/Titan-Zero\/issues\/615\)/);
  assert.ok(status.length > 0, "status document remains available");
});

test("installation guide uses the new product name without breaking historical deployment identifiers", () => {
  assert.match(installation, /^# Supercharged Installation Guide/m);
  assert.match(installation, /historical ZIP names, PM2 service identifiers, database names, and package paths/);
  assert.match(installation, /pm2 start npm --name "agentlabs"/);
  assert.match(installation, /issue #37/);
});
