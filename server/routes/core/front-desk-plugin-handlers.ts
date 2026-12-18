/** Express handlers for the three Front Desk plugin routes (pair, hosted AI, plan check).
 *
 * front-desk-routes.ts mounts them with their rate limiters at TZFD_PAIR_PATH, TZFD_AI_PATH and
 * TZFD_ENTITLEMENTS_PATH. They live here, with no database or logger import, so a test can mount the
 * same handlers in a real Express app over a test store (tests/infrastructure/front-desk-mounted-auth.test.mjs).
 *
 * Each handler only passes the exact request bytes and headers to the service and sends its answer as-is,
 * because the signature covers those bytes. All authentication is in the service (site HMAC, bearer secret,
 * timestamp window, single-use nonce, live binding); see server/infrastructure/front-desk/service.ts and #477.
 */
import type { Request, Response } from "express";
import type { HttpAnswer } from "../../infrastructure/front-desk/service.ts";

export type FrontDeskPluginService = {
  pair(rawBody: string, headers: Record<string, unknown>): Promise<HttpAnswer>;
  handleAi(rawBody: unknown, headers: Record<string, unknown>): Promise<HttpAnswer>;
  entitlements(headers: Record<string, unknown>): Promise<HttpAnswer>;
};

const BAD_REQUEST: HttpAnswer = { status: 400, headers: { "Content-Type": "application/json" }, body: '{"error":"bad_request"}' };

function send(res: Response, answer: HttpAnswer): void {
  for (const [name, value] of Object.entries(answer.headers)) res.setHeader(name, value);
  // The signature covers these exact bytes, so they are sent as-is (no JSON re-encoding).
  res.status(answer.status).send(answer.body);
}

/** The bytes the JSON body parser saw (server/index.ts keeps them as req.rawBody). Null when there were none. */
function rawBodyOf(req: Request): string | null {
  const raw = (req as Request & { rawBody?: unknown }).rawBody;
  return Buffer.isBuffer(raw) ? raw.toString("utf8") : null;
}

/** logError gets a fixed message and the error. It must not log request headers or bodies, which hold secrets. */
export function createFrontDeskPluginHandlers(service: FrontDeskPluginService, logError: (message: string, error: unknown) => void) {
  return {
    async pair(req: Request, res: Response): Promise<void> {
      try {
        const raw = rawBodyOf(req);
        if (raw === null) return send(res, BAD_REQUEST);
        send(res, await service.pair(raw, req.headers as Record<string, unknown>));
      } catch (error) {
        logError("Front Desk pairing failed", error);
        res.status(503).json({ error: "unavailable" });
      }
    },

    async ai(req: Request, res: Response): Promise<void> {
      try {
        const raw = rawBodyOf(req);
        if (raw === null) return send(res, BAD_REQUEST);
        send(res, await service.handleAi(raw, req.headers as Record<string, unknown>));
      } catch (error) {
        logError("Front Desk AI request failed", error);
        res.status(503).json({ error: "unavailable" });
      }
    },

    async entitlements(req: Request, res: Response): Promise<void> {
      try {
        send(res, await service.entitlements(req.headers as Record<string, unknown>));
      } catch (error) {
        logError("Front Desk plan check failed", error);
        res.status(503).json({ error: "unavailable" });
      }
    },
  };
}
