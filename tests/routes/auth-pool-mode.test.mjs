// Licence: original TitanZero test code. No Mastra or VoltAgent source is copied.
// Issue #471 phase 5: isolated mode must never fall back to the main pool for login secrets.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolveAuthPoolMode } from "../../server/auth/auth-pool-mode.ts";

const MAIN = "postgres://desk_app:x@db/app";
const AUTH = "postgres://auth_login:y@db/app";

test("shared mode falls back to the main pool when no auth URL is set", () => {
  assert.deepEqual(resolveAuthPoolMode({ DATABASE_URL: MAIN }), { kind: "shared" });
});

test("a separate auth URL is used without isolated mode", () => {
  assert.deepEqual(resolveAuthPoolMode({ DATABASE_URL: MAIN, AUTH_DATABASE_URL: AUTH }), { kind: "separate", url: AUTH, isolated: false });
});

test("isolated mode refuses to start without AUTH_DATABASE_URL", () => {
  assert.throws(() => resolveAuthPoolMode({ DATABASE_URL: MAIN, AUTH_SECRETS_ISOLATED: "true" }), /needs AUTH_DATABASE_URL/);
  assert.throws(() => resolveAuthPoolMode({ DATABASE_URL: MAIN, AUTH_SECRETS_ISOLATED: "TRUE", AUTH_DATABASE_URL: "  " }), /needs AUTH_DATABASE_URL/);
});

test("isolated mode refuses the main database URL as the auth URL", () => {
  assert.throws(() => resolveAuthPoolMode({ DATABASE_URL: MAIN, AUTH_SECRETS_ISOLATED: "true", AUTH_DATABASE_URL: MAIN }), /its own restricted role/);
});

test("a separate URL cannot assert isolation while the credential store is in legacy layout", () => {
  for (const authUrl of [AUTH, MAIN + "?application_name=auth", MAIN.replace("postgres:", "postgresql:")]) {
    assert.throws(() => resolveAuthPoolMode({ DATABASE_URL: MAIN, AUTH_SECRETS_ISOLATED: "true", AUTH_DATABASE_URL: authUrl }), /legacy tables/);
  }
});

test("explicit false keeps existing separate or shared mode; malformed flags fail closed", () => {
  assert.deepEqual(resolveAuthPoolMode({ DATABASE_URL: MAIN, AUTH_SECRETS_ISOLATED: " FALSE " }), { kind: "shared" });
  assert.deepEqual(resolveAuthPoolMode({ DATABASE_URL: MAIN, AUTH_SECRETS_ISOLATED: "false", AUTH_DATABASE_URL: AUTH }), { kind: "separate", url: AUTH, isolated: false });
  for (const flag of ["1", "yes", "ture", "enabled"]) {
    assert.throws(() => resolveAuthPoolMode({ DATABASE_URL: MAIN, AUTH_SECRETS_ISOLATED: flag }), /must be true or false/);
  }
});

test("server/db.ts builds authPool through resolveAuthPoolMode", () => {
  const src = readFileSync(new URL("../../server/db.ts", import.meta.url), "utf8");
  assert.match(src, /resolveAuthPoolMode\(process\.env\)/);
  assert.match(src, /mode\.kind === 'shared'/);
});

test("database pool diagnostics never include connection URLs or raw driver errors", () => {
  const src = readFileSync(new URL("../../server/db.ts", import.meta.url), "utf8");
  const logLines = src.split(/\r?\n/).filter(line => /logger\.(info|error|warn|debug)\(/.test(line));
  assert.ok(logLines.length >= 4);
  for (const line of logLines) {
    assert.doesNotMatch(line, /\bDATABASE_URL\b|authUrl|maskedUrl|connectionString|err\.(message|stack)|\berror\.(message|stack)/, line.replace("AUTH_DATABASE_URL not set", ""));
  }
  assert.match(src, /logger\.info\('\[DB Pool\] Main connection pool initialized'\)/);
  assert.match(src, /logger\.error\('\[DB Pool\] Idle main client error'\)/);
  assert.match(src, /logger\.error\('\[DB Pool\] Idle auth client error'\)/);
});
