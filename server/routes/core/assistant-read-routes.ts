import type { Express, RequestHandler, Response } from 'express';
import type { AuthRequest } from '../../middleware/auth';
import { getCompanyScope } from '../../middleware/company-scope.ts';
import { answerCustomerRead } from '../../intelligence/assistant-customer-read.ts';
import type { ToolRegistry } from '../../workforce/runtime/tool-registry.ts';

export function registerAssistantReadRoutes(app: Express, deps: { authenticate: RequestHandler; requireMember: RequestHandler; registry: ToolRegistry | null }): void {
  app.post('/api/desk/assistant/read', deps.authenticate, deps.requireMember, async (req: AuthRequest, res: Response) => {
    if (typeof req.userId !== 'string' || !req.userId || req.user?.id !== req.userId) return res.status(401).json({ error: 'Authentication required' });
    const body: unknown = req.body;
    if (!body || typeof body !== 'object' || Object.getPrototypeOf(body) !== Object.prototype || Object.keys(body).length !== 1 || !Object.hasOwn(body, 'text')) return res.status(400).json({ error: 'Invalid Assistant request' });
    const text = (body as { text: unknown }).text;
    if (typeof text !== 'string' || !text.trim() || text.length > 256) return res.status(400).json({ error: 'Invalid Assistant request' });
    let companyId: string;
    try { companyId = getCompanyScope(req); } catch { return res.status(403).json({ error: 'Company scope required' }); }
    const answer = await answerCustomerRead(deps.registry, { companyId, actorId: req.userId, purpose: 'assistant', nowMs: Date.now() }, text);
    res.setHeader('Cache-Control', 'no-store');
    if (answer.kind === 'unavailable') return res.status(503).json({ error: 'Assistant read unavailable' });
    return res.json({ data: answer });
  });
}
