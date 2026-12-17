// Licence: original TitanZero test code. No Mastra or VoltAgent source is copied.
// Issue #471 phase 6: refresh token rotation with reuse detection, sign-out on password reset and change,
// and the cookie and cross-origin rules on the sign-in routes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { classifyRefreshToken, REFRESH_REUSE_GRACE_MS } from "../../server/auth/refresh-rotation.ts";

const ROOT = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8").replace(/\r\n/g, "\n");
const now = new Date("2026-12-14T10:00:00Z");
const later = new Date("2027-01-01T00:00:00Z");

test("a valid, unexpired token is rotated", () => {
  assert.equal(classifyRefreshToken({ isValid: true, expiresAt: later, lastUsedAt: null }, now), "active");
});

test("an unknown token is missing, and an expired one is expired even if it was replaced", () => {
  assert.equal(classifyRefreshToken(null, now), "missing");
  const past = new Date("2026-12-14T09:59:59Z");
  assert.equal(classifyRefreshToken({ isValid: true, expiresAt: past, lastUsedAt: null }, now), "expired");
  assert.equal(classifyRefreshToken({ isValid: false, expiresAt: past, lastUsedAt: past }, now), "expired");
});

test("a token replaced moments ago is a second tab, not theft", () => {
  const replaced = new Date(now.getTime() - 5_000);
  assert.equal(classifyRefreshToken({ isValid: false, expiresAt: later, lastUsedAt: replaced }, now), "concurrent");
  const edge = new Date(now.getTime() - REFRESH_REUSE_GRACE_MS);
  assert.equal(classifyRefreshToken({ isValid: false, expiresAt: later, lastUsedAt: edge }, now), "concurrent");
});

test("a token replaced earlier, or with no replace time, is treated as reused", () => {
  const replaced = new Date(now.getTime() - REFRESH_REUSE_GRACE_MS - 1);
  assert.equal(classifyRefreshToken({ isValid: false, expiresAt: later, lastUsedAt: replaced }, now), "reused");
  assert.equal(classifyRefreshToken({ isValid: false, expiresAt: later, lastUsedAt: null }, now), "reused");
  // A replace time in the future (clock trouble) never counts as the grace window.
  assert.equal(classifyRefreshToken({ isValid: false, expiresAt: later, lastUsedAt: new Date(now.getTime() + 1000) }, now), "reused");
});

function refreshHandler() {
  const src = read("server/routes/auth-routes.ts");
  const start = src.indexOf('router.post("/api/auth/refresh"');
  const end = src.indexOf('router.post("/api/auth/logout"', start);
  assert.ok(start > 0 && end > start);
  return src.slice(start, end);
}

test("refresh classifies the presented token and rotates only an active one", () => {
  const h = refreshHandler();
  assert.match(h, /credentials\.findRefreshTokenByHash\(hashedToken\)/);
  assert.match(h, /classifyRefreshToken\(tokenRecord, now\)/);
  assert.doesNotMatch(h, /findValidRefreshToken/);
  assert.match(h, /if \(state === "active"\) \{[\s\S]*credentials\.rotateRefreshToken\(tokenRecord\.id,/);
  // The new token keeps the session's original expiry and its company.
  assert.match(h, /expiresAt: tokenRecord\.expiresAt,/);
  assert.match(h, /companyId: company\.companyId,/);
  assert.match(h, /if \(rotated\) setRefreshTokenCookie\(res, next\.token, tokenRecord\.expiresAt\);/);
});

test("refresh ends every session when a replaced token comes back", () => {
  const h = refreshHandler();
  assert.match(h, /if \(state === "reused"\) \{\s*\/\/[^\n]*\n\s*await credentials\.invalidateAllRefreshTokensForUser\(tokenRecord\.userId\);[\s\S]{0,200}clearRefreshTokenCookie\(res\);/);
  assert.match(h, /code: "SESSION_REVOKED"/);
  // Reuse is decided before any user lookup, so a stolen token learns nothing about the account.
  assert.ok(h.indexOf('state === "reused"') < h.indexOf("storage.getUser("));
});

test("refresh still checks suspension, two-step and company access before issuing anything", () => {
  const h = refreshHandler();
  const rotate = h.indexOf("rotateRefreshToken(");
  for (const check of ["user.isActive === false", "twoStepAllowsRefresh(", "resolveRefreshCompany("]) {
    const at = h.indexOf(check);
    assert.ok(at > 0 && at < rotate, `${check} comes before rotation`);
  }
  // Every 401 that ends a token also clears the cookie, so the browser stops sending a dead token.
  const blocks = h.split("return res.status(401)");
  for (const block of blocks.slice(0, -1)) assert.match(block.slice(-400), /clearRefreshTokenCookie\(res\);\s*$/);
});

test("password reset signs the account out everywhere", () => {
  const src = read("server/routes/auth-routes.ts");
  const start = src.indexOf('router.post("/api/auth/forgot-password/reset"');
  const reset = src.slice(start, src.indexOf("router.post(", start + 10));
  assert.match(reset, /credentials\.resetPasswordWithProof\(\{[\s\S]*userId: existingUser\.id,[\s\S]*proofHash: verifiedOTP\.otpCode, passwordHash: hashedPassword/);
  assert.doesNotMatch(reset, /credentials\.setPasswordHash|credentials\.invalidateAllRefreshTokensForUser/);
  assert.match(reset, /clearRefreshTokenCookie\(res\)/);
});

test("change password signs out other devices and keeps this one", () => {
  const src = read("server/routes/auth-account-routes.ts");
  const start = src.indexOf('router.post("/api/auth/change-password"');
  const change = src.slice(start, src.indexOf("router.", start + 30));
  assert.match(change, /credentials\.invalidateOtherRefreshTokensForUser\(req\.userId!, hashRefreshToken\(currentRefresh\)\)/);
  assert.match(change, /else \{\s*await credentials\.invalidateAllRefreshTokensForUser\(req\.userId!\);/);
});

test("the stay-signed-in cookie is HttpOnly, SameSite=Strict and scoped to /api/auth", () => {
  const src = read("server/middleware/auth.ts");
  const start = src.indexOf("export function setRefreshTokenCookie(");
  const fn = src.slice(start, src.indexOf("\n}\n", start));
  assert.match(fn, /httpOnly: true/);
  assert.match(fn, /secure: isProduction/);
  assert.match(fn, /sameSite: 'strict'/);
  assert.match(fn, /path: '\/api\/auth'/);
  // A rotated cookie never outlives its session, and never exceeds the full period.
  assert.match(fn, /Math\.min\(fullPeriod, expiresAt\.getTime\(\) - Date\.now\(\)\)/);
});

function serverFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...serverFiles(p));
    else if (/\.(ts|mjs|js)$/.test(name)) out.push(p);
  }
  return out;
}

test("no server code allows credentialed cross-origin calls", () => {
  // The site sends CORS headers only for the website widget (/widget and the widget API), never with
  // credentials, so a page on another origin cannot call the sign-in routes with the user's cookie.
  const offenders = serverFiles(new URL("server/", ROOT).pathname).filter((f) => {
    const src = readFileSync(f, "utf8");
    return /Access-Control-Allow-Credentials/i.test(src) || /credentials:\s*true/.test(src) || /from ['"]cors['"]/.test(src);
  });
  assert.deepEqual(offenders, []);
});
