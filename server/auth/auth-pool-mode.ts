// Decides which connection the login-secret store uses (#471 phase 5).
//
// Shared mode (default): with no AUTH_DATABASE_URL the store falls back to the main pool, exactly as
// before this refactor.
// A separate connection is not proof of secret isolation. The credential store still targets the
// legacy public tables. Until the schema cutover and restricted-role verification are implemented,
// reject AUTH_SECRETS_ISOLATED=true rather than claiming protection that does not exist.

export type AuthPoolMode =
  | { kind: "shared" }
  | { kind: "separate"; url: string; isolated: boolean };

export function resolveAuthPoolMode(env: Record<string, string | undefined>): AuthPoolMode {
  const authUrl = env.AUTH_DATABASE_URL?.trim() || "";
  const flag = (env.AUTH_SECRETS_ISOLATED ?? "").trim().toLowerCase();
  if (flag !== "" && flag !== "false" && flag !== "true") {
    throw new Error("AUTH_SECRETS_ISOLATED must be true or false; refusing an ambiguous security configuration");
  }
  const isolated = flag === "true";
  if (isolated) {
    if (!authUrl) {
      throw new Error("AUTH_SECRETS_ISOLATED=true needs AUTH_DATABASE_URL; refusing to use the main pool for login secrets");
    }
    if (authUrl === (env.DATABASE_URL ?? "").trim()) {
      throw new Error("AUTH_SECRETS_ISOLATED=true needs AUTH_DATABASE_URL to use its own restricted role, not DATABASE_URL");
    }
    throw new Error("AUTH_SECRETS_ISOLATED=true is unavailable: the credential store still uses legacy tables. Complete and verify the restricted schema cutover first");
  }
  if (!authUrl) return { kind: "shared" };
  return { kind: "separate", url: authUrl, isolated };
}
