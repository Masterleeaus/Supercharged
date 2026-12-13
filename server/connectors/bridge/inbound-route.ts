/**
 * The public bridge address (#359): POST /api/bridge/:companyId/:bridgeId.
 *
 * It needs no sign-in because Zapier, Make and n8n cannot hold one. Instead the request must carry a valid
 * HMAC-SHA256 signature over the exact body and a timestamp inside the window, and the same signature is refused
 * if sent again (inbound.ts). Unknown companies, unknown bridges and bad signatures all get the same 401, so ids
 * cannot be probed. The bridge is looked up only inside the company in the path. Owner approved, signed requests
 * only, on 2026-12-13 (tests/security/route-auth-allowlist.json). Kept in its own router so nothing mounts it
 * behind a sign-in by mistake and the route audit sees it as public.
 */
import { Router, type Request, type Response } from 'express';
import { isCompanyId } from '../../infrastructure/database/tenant-context.ts';
import { isBridgeId } from './bridge-store.ts';
import type { BridgeRouteDeps } from './routes.ts';

type RawRequest = Request & { rawBody?: unknown };

const UNAUTHORIZED = { ok: false, error: 'unauthorized' };

function headerValue(req: Request, name: string): string {
  const value = req.headers[name];
  return typeof value === 'string' ? value : '';
}

export function createBridgeInboundRouter(deps: Pick<BridgeRouteDeps, 'handler' | 'forCompany'>): Router {
  const router = Router();

  router.post('/api/bridge/:companyId/:bridgeId', async (req: Request, res: Response) => {
    const companyId = req.params.companyId;
    const bridgeId = req.params.bridgeId;
    const raw = (req as RawRequest).rawBody;
    if (!isCompanyId(companyId) || !isBridgeId(bridgeId)) return res.status(401).json(UNAUTHORIZED);
    if (!Buffer.isBuffer(raw)) return res.status(400).json({ ok: false, error: 'json_body_required' });
    try {
      const result = await deps.forCompany(companyId, () => deps.handler.handle({
        bridgeId,
        rawBody: raw.toString('utf8'),
        timestampHeader: headerValue(req, 'x-titan-timestamp'),
        signatureHeader: headerValue(req, 'x-titan-signature'),
      }));
      return res.status(result.status).json(result.body);
    } catch {
      return res.status(503).json({ ok: false, error: 'unavailable' });
    }
  });

  return router;
}
