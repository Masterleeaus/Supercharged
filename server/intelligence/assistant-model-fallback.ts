/**
 * Assistant model fallback (issue 474 on the shared runtime of issue 710).
 *
 * The workspace Assistant answers verified read questions without a model (assistant-customer-read.ts). Only when
 * that path says "unsupported" may the route ask this fallback for a bounded text draft. The draft runs on the
 * business's own workforce runtime (company-runtime.ts) as a single model turn with no tools, so it can never read
 * or change business records.
 *
 * It asks the model only when all of these hold, and otherwise answers "unsupported" without creating a run:
 *   - the business has a paid plan for the Assistant (owner decision 16 December 2026, ai-feature-access.ts);
 *   - the Workspace Assistant role is in the loaded catalogue;
 *   - the business has its own runtime with a configured model.
 * The runtime then checks again before the call: one active roster agent with that role, operator controls, and
 * the paid-plan check. A refusal there cancels the queued run and answers "unsupported". A model outage, a spent
 * budget or an uncertain outcome answers "unavailable". The member's question is the prompt; nothing from the
 * request body chooses the business, the member, the role or the limits.
 */
import { roleVersion } from '../workforce/catalogue/prompt-version.ts';
import type { RoleCatalogue } from '../workforce/catalogue/loader.ts';
import { createTeam } from '../workforce/runtime/team.ts';
import type { WorkforceRuntime } from '../workforce/runtime/compose.ts';
import type { AiFeatureAccess } from '../workforce/runtime/ai-feature-access.ts';
import type { TrustedContext } from './contracts.ts';

export const ASSISTANT_ROLE_ID = 'workspace-assistant';
/** Longest draft returned to the member. Longer text is cut at this length. */
export const MAX_DRAFT_CHARS = 4000;
const DEFAULT_OUTPUT_TOKENS = 400;
const DEFAULT_RUN_TOKENS = 1200;
const MAX_QUESTION_CHARS = 256;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AssistantDraftAnswer = { kind: 'draft'; text: string } | { kind: 'unsupported' | 'unavailable' };

export interface AssistantModelFallbackDeps {
  runtimes: { forCompany(companyId: unknown): Promise<WorkforceRuntime | null> };
  catalogue: () => RoleCatalogue | undefined;
  access: AiFeatureAccess;
  /** Most output tokens per draft, 1 to 2048. Default 400. */
  maxOutputTokens?: number;
  /** Token budget for the run, at least maxOutputTokens. Default 1200. */
  maxRunTokens?: number;
}

export interface AssistantModelFallback {
  draft(context: TrustedContext, text: unknown): Promise<AssistantDraftAnswer>;
}

/** Refusals that mean the business is not set up or not allowed: nothing was sent to the model. */
const NOT_SET_UP = new Set(['model_not_configured', 'model_authorization_denied', 'model_run_not_supported']);

function systemPrompt(template: string): string {
  return template.replaceAll('{{company_name}}', 'this business').replaceAll('{{vertical}}', 'service');
}

export function createAssistantModelFallback(deps: AssistantModelFallbackDeps): AssistantModelFallback {
  if (!deps || typeof deps.runtimes?.forCompany !== 'function' || typeof deps.catalogue !== 'function' || typeof deps.access?.allowed !== 'function') {
    throw new TypeError('assistant model fallback needs runtimes, a catalogue and the AI feature access check');
  }
  const maxOutputTokens = deps.maxOutputTokens ?? DEFAULT_OUTPUT_TOKENS;
  const maxRunTokens = deps.maxRunTokens ?? DEFAULT_RUN_TOKENS;
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1 || maxOutputTokens > 2048) throw new TypeError('maxOutputTokens must be 1 to 2048');
  if (!Number.isSafeInteger(maxRunTokens) || maxRunTokens < maxOutputTokens) throw new TypeError('maxRunTokens must be at least maxOutputTokens');

  return {
    async draft(context, text) {
      if (!context || typeof context.companyId !== 'string' || !UUID.test(context.companyId) || typeof context.actorId !== 'string' || !context.actorId) {
        return { kind: 'unsupported' };
      }
      if (typeof text !== 'string' || !text.trim() || text.length > MAX_QUESTION_CHARS) return { kind: 'unsupported' };
      const companyId = context.companyId;
      try {
        if ((await deps.access.allowed(companyId, 'assistant')) !== true) return { kind: 'unsupported' };
        const role = deps.catalogue()?.get(ASSISTANT_ROLE_ID);
        if (!role) return { kind: 'unsupported' };
        const runtime = await deps.runtimes.forCompany(companyId);
        if (!runtime || runtime.companyScope !== companyId || runtime.model === null) return { kind: 'unsupported' };

        const team = createTeam(
          { id: ASSISTANT_ROLE_ID, name: 'Assistant', members: [{ roleId: ASSISTANT_ROLE_ID, coordinator: true }] },
          { getRole: (id) => (id === ASSISTANT_ROLE_ID ? role : null) },
        );
        const created = await runtime.engine.createRun({
          companyId,
          team,
          budget: { maxTokens: maxRunTokens, maxToolCalls: 0 },
          roleVersion: roleVersion(role),
        });
        if (created.ok === false) return { kind: 'unavailable' };
        const runId = created.run.id;
        const result = await runtime.engine.startRun(companyId, runId, {
          system: systemPrompt(role.systemPrompt),
          prompt: text.trim(),
          maxOutputTokens,
        });
        if (result.ok === false) {
          if (NOT_SET_UP.has(result.reason)) {
            // Refused before the model call: the run is still queued, so close it rather than leave it waiting.
            await runtime.engine.cancel(companyId, runId, 'assistant_not_available').catch(() => undefined);
            return { kind: 'unsupported' };
          }
          return { kind: 'unavailable' };
        }
        const draft = result.detail?.draft;
        if (typeof draft !== 'string' || !draft.trim()) return { kind: 'unavailable' };
        return { kind: 'draft', text: draft.trim().slice(0, MAX_DRAFT_CHARS) };
      } catch {
        return { kind: 'unavailable' };
      }
    },
  };
}
