/**
 * Typed helpers for the connector admin screen (#351, #353).
 *
 * Server contract (server/connectors/admin/routes.ts), admin only, company from the session:
 *   GET    /api/connectors                    -> { connectors: ConnectorRow[] }
 *   POST   /api/connectors/:id/api-key        { apiKey, config? } -> { connected: true }
 *   POST   /api/connectors/:id/oauth/start    -> { url }
 *   POST   /api/connectors/oauth/complete     { state, code } -> { connectorId, connected: true }
 *   POST   /api/connectors/:id/test           -> { ok, checkedAt, code?, guide? }
 *   POST   /api/connectors/:id/pause|resume   -> { paused }
 *   DELETE /api/connectors/:id                -> { connected: false }
 *
 * Errors come back as { error, message, fix }. The screen shows message and fix, never a raw code.
 * No response carries a key or token.
 */
import { ApiError, apiRequest } from "@/lib/queryClient";

export type ConnectorHealthState = "not_connected" | "paused" | "healthy" | "attention" | "failing";

export interface ConnectorProblem {
  code: string;
  message: string;
  fix: string;
}

export interface ConnectorRow {
  connectorId: string;
  displayName: string;
  state: ConnectorHealthState;
  auth: "oauth2" | "api_key" | "none";
  connected: boolean;
  enabled: boolean;
  paused: boolean;
  oauthAvailable: boolean;
  lastSuccessAt: string | null;
  errorCount: number;
  deadLetterCount: number;
  tokenExpiresAt: string | null;
  problems: ConnectorProblem[];
}

export type ConnectorTestResult =
  | { ok: true; checkedAt: string }
  | { ok: false; code: string; guide: { message: string; fix: string }; checkedAt: string };

export const connectorsQueryKey = ["/api/connectors"] as const;

const path = (id: string) => `/api/connectors/${encodeURIComponent(id)}`;

export async function listConnectors(): Promise<ConnectorRow[]> {
  const res = await apiRequest("GET", "/api/connectors");
  const body = (await res.json()) as { connectors?: ConnectorRow[] };
  return body.connectors ?? [];
}

export async function saveApiKey(id: string, apiKey: string, config: Record<string, string> = {}): Promise<void> {
  await apiRequest("POST", `${path(id)}/api-key`, { apiKey, config });
}

export async function startOAuth(id: string): Promise<string> {
  const res = await apiRequest("POST", `${path(id)}/oauth/start`);
  const body = (await res.json()) as { url: string };
  return body.url;
}

export async function completeOAuth(state: string, code: string): Promise<string> {
  const res = await apiRequest("POST", "/api/connectors/oauth/complete", { state, code });
  const body = (await res.json()) as { connectorId: string };
  return body.connectorId;
}

export async function testConnector(id: string): Promise<ConnectorTestResult> {
  const res = await apiRequest("POST", `${path(id)}/test`);
  return (await res.json()) as ConnectorTestResult;
}

export async function setPaused(id: string, paused: boolean): Promise<void> {
  await apiRequest("POST", `${path(id)}/${paused ? "pause" : "resume"}`);
}

export async function disconnectConnector(id: string): Promise<void> {
  await apiRequest("DELETE", path(id));
}

/** Turns a failed call into the server's plain message and fix. */
export function connectorErrorText(err: unknown): { message: string; fix: string | null } {
  if (err instanceof ApiError) {
    const data = (err.data ?? {}) as { message?: unknown; fix?: unknown };
    if (err.status === 404 && typeof data.message !== "string") {
      return { message: "Connectors are not set up on this server yet.", fix: null };
    }
    if (typeof data.message === "string") {
      return { message: data.message, fix: typeof data.fix === "string" ? data.fix : null };
    }
    return { message: err.message, fix: null };
  }
  return { message: "Something went wrong. Please try again.", fix: null };
}

/** The vendor sign-in page is only opened over https. */
export function isSafeOAuthUrl(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}
