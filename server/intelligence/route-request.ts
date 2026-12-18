import type { Intent, TrustedContext } from './contracts.ts';
import { prepareLocalRequest, type PreparationDefinition, type PreparedRequest } from './prepare-request.ts';
import type { FactCandidate } from './resolve-fact.ts';

/**
 * Deterministic-first routing for #735/#736. Every request is resolved locally first:
 * exact intent, verified facts, then clarification or abstention. Only a request that no
 * exact local rule recognises may be offered to the bounded model fallback (#710).
 * This module never calls a model, never dispatches and never grants authority.
 */
export const MAX_FALLBACK_TEXT = 256;

export type RouteDecision =
  | {
      readonly kind: 'deterministic';
      readonly intent: Intent;
      readonly provenance: Extract<PreparedRequest, { kind: 'prepared' }>['provenance'];
      readonly modelCallAvoided: true;
    }
  | { readonly kind: 'clarify'; readonly missing: readonly string[]; readonly modelCallAvoided: true }
  | { readonly kind: 'choose'; readonly candidates: readonly string[]; readonly modelCallAvoided: true }
  | { readonly kind: 'reject'; readonly modelCallAvoided: true }
  | {
      /** No exact local rule matched. The caller may use #710 only within these bounds; it must not
       * receive facts, identifiers or capability grants beyond the redacted request text. */
      readonly kind: 'model_fallback';
      readonly reason: 'unsupported';
      readonly fallback: { readonly maxTextChars: typeof MAX_FALLBACK_TEXT; readonly maxCalls: 1 };
      readonly modelCallAvoided: false;
    };

const frozenDecision = <T extends RouteDecision>(decision: T): T => Object.freeze(decision);

/** Pure routing. Invalid or untrusted input is rejected and never sent to a model. */
export function routeRequest(
  context: TrustedContext,
  text: unknown,
  definitions: readonly PreparationDefinition[],
  facts: readonly FactCandidate[],
): RouteDecision {
  const prepared = prepareLocalRequest(context, text, definitions, facts);
  switch (prepared.kind) {
    case 'prepared':
      return frozenDecision({ kind: 'deterministic', intent: prepared.intent, provenance: prepared.provenance, modelCallAvoided: true });
    case 'clarify':
      return frozenDecision({ kind: 'clarify', missing: prepared.missing, modelCallAvoided: true });
    case 'ambiguous':
      return frozenDecision({ kind: 'choose', candidates: prepared.candidates, modelCallAvoided: true });
    case 'invalid':
      return frozenDecision({ kind: 'reject', modelCallAvoided: true });
    case 'unsupported': {
      // Bounded fallback only when text is an ordinary string within the limit.
      if (typeof text !== 'string' || text.length === 0 || text.length > MAX_FALLBACK_TEXT) {
        return frozenDecision({ kind: 'reject', modelCallAvoided: true });
      }
      return frozenDecision({
        kind: 'model_fallback',
        reason: 'unsupported',
        fallback: Object.freeze({ maxTextChars: MAX_FALLBACK_TEXT, maxCalls: 1 as const }),
        modelCallAvoided: false,
      });
    }
    default:
      return frozenDecision({ kind: 'reject', modelCallAvoided: true });
  }
}

/** Planning receipt only. `modelCallAvoided: false` identifies a fallback candidate; it does not
 * record a provider call, permission, usage or cost. The existing runtime owns execution receipts. */
export function routeReceipt(decision: RouteDecision): { readonly route: RouteDecision['kind']; readonly modelCallAvoided: boolean } {
  return Object.freeze({ route: decision.kind, modelCallAvoided: decision.modelCallAvoided });
}
