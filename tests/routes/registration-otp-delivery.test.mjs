import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { register } from "tsx/esm/api";

register();
// The route uses the injected stores; any unexpected real DB connection fails locally.
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/unused";
const { createAuthRoutes } = await import("../../server/routes/auth-routes.ts");

test("rejected signup email reports a retryable error; accepted retry can verify", async (t) => {
  const email = "signup@example.test";
  const otps = [];
  const deliveries = [];
  const forward = (_req, _res, next) => next();
  const app = express();
  app.use(express.json());
  app.use(createAuthRoutes({
    storage: { getUserByEmail: async () => null, getGlobalSetting: async () => null },
    credentials: {
      countOtpsSince: async () => otps.length,
      createOtp: async (row) => { otps.push({ ...row, id: otps.length + 1, attempts: 0 }); },
      latestOtp: async () => otps.at(-1),
      markOtpVerified: async (id, expectedHash) => { const row = otps[id - 1]; if (row.verified || row.otpCode !== expectedHash) return false; row.verified = true; return true; },
    },
    authenticateToken: forward,
    checkUserActive: () => forward,
    requireRole: () => forward,
    authRateLimiter: forward,
    strictRateLimiter: forward,
    emailService: {
      sendOTPEmail: async (_email, code) => {
        deliveries.push(code);
        return { success: deliveries.length > 1 };
      },
    },
  }));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve())));
  await once(server, "listening");
  const post = async (path, body) => fetch(`http://127.0.0.1:${server.address().port}/api/auth/${path}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, ...body }),
  });

  const rejected = await post("send-otp", {});
  assert.equal(rejected.status, 503);
  assert.deepEqual(await rejected.json(), { error: "Could not send the verification code. Please try again." });

  const accepted = await post("send-otp", {});
  assert.equal(accepted.status, 200);
  assert.equal((await accepted.json()).success, true);
  const verified = await post("verify-otp", { otpCode: deliveries[1] });
  assert.equal(verified.status, 200);
  assert.equal((await verified.json()).success, true);
  assert.equal(otps[1].verified, true);

  assert.equal((await post("send-otp", {})).status, 200);
  assert.equal((await post("send-otp", {})).status, 429);
  assert.equal(deliveries.length, 3);
});
