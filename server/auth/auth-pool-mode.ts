// Decides which connection the login-secret store uses (#471 phase 5).
//
// Shared mode (default): with no AUTH_DATABASE_URL the store falls back to the main pool, exactly as
// before this refactor.
// Isolated mode (AUTH_SECRETS_ISOLATED=true): the store must have its own restricted connection. A
// missing AUTH_DATABASE_URL, or one equal to DATABASE_URL, stops start-up instead of falling back,
// so a production cutover can never quietly read secrets through the main app role.

export type AuthPoolMode =
  | { kind: "shared" }
  | { kind: "separate"; url: string; isolated: boolean };

export function resolveAuthPoolMode(env: Record<string, string | undefined>): AuthPoolMode {
  const authUrl = env.AUTH_DATABASE_URL?.trim() || "";
  const isolated = (env.AUTH_SECRETS_ISOLATED ?? "").trim().toLowerCase() === "true";
  if (isolated) {
    if (!authUrl) {
      throw new Error("AUTH_SECRETS_ISOLATED=true needs AUTH_DATABASE_URL; refusing to use the main pool for login secrets");
    }
    if (authUrl === (env.DATABASE_URL ?? "").trim()) {
      throw new Error("AUTH_SECRETS_ISOLATED=true needs AUTH_DATABASE_URL to use its own restricted role, not DATABASE_URL");
    }
  }
  if (!authUrl) return { kind: "shared" };
  return { kind: "separate", url: authUrl, isolated };
}
