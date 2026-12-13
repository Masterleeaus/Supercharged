/**
 * Supercharged's own bridge actions (#359). A bridge whose connector is "supercharged" calls these instead of an
 * outside connector, so a Zapier or Make scenario can put work into the app itself.
 *
 * lead.create: one enquiry into the company lead inbox, validated by the shared lead intake rules. The request id
 * stands in as the source reference when the scenario sends none, so a retried step returns the first lead.
 */
import { normalizeLead, type LeadProblem } from '../leads/lead-intake.ts';
import type { LeadInboxStore } from '../leads/intake-lead-store.ts';

export const NATIVE_BRIDGE_CONNECTOR_ID = 'supercharged';

export class NativeActionValidationError extends Error {
  constructor(readonly errors: LeadProblem[]) {
    super('validation');
    this.name = 'NativeActionValidationError';
  }
}

export interface NativeBridgeAction {
  kind: 'write';
  run(companyId: string, input: unknown, requestId: string): Promise<Record<string, unknown>>;
}

export type NativeBridgeActions = Record<string, NativeBridgeAction>;

export const NATIVE_BRIDGE_ACTION_NAMES = ['lead.create'] as const;

export function createNativeBridgeActions(deps: { leads: LeadInboxStore; now?: () => Date }): NativeBridgeActions {
  const now = deps.now ?? (() => new Date());
  return {
    'lead.create': {
      kind: 'write',
      async run(companyId, input, requestId) {
        const raw = input !== null && typeof input === 'object' && !Array.isArray(input) ? { ...(input as Record<string, unknown>) } : input;
        if (raw !== null && typeof raw === 'object' && !Array.isArray(raw) && (raw as Record<string, unknown>).sourceRef === undefined) {
          (raw as Record<string, unknown>).sourceRef = requestId;
        }
        const result = normalizeLead('bridge', raw, now());
        if (result.ok === false) throw new NativeActionValidationError(result.errors);
        const saved = await deps.leads.save(companyId, result.lead);
        return { leadId: saved.leadId, created: saved.created, customerLeadId: saved.customerLeadId };
      },
    },
  };
}
