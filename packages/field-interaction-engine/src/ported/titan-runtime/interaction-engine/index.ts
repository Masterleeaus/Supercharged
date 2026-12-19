// Donor e74cfa4523de1fc33fa7c7b867cc90accecc2923; packages/titan-platform/src/ported/titan-runtime/interaction-engine/index.ts; blob 0f81acf64676b77db4ceffa842857af03b9ed736.
// @ts-nocheck
// Ported from Titan Zero extension (portable-core): titan-runtime/interaction-engine/index.mjs
export { reasonWithLocalBrain, LOCALBRAIN_VERSION, DEFAULT_LOCALBRAIN_MIN_CONFIDENCE } from "./localbrain.ts";
import { freezeEnvelope } from "../boundary.ts";
export { CANONICAL_SURFACES, INTERACTION_SCHEMA_VERSION, canonicalSurface, createInteractionContext, createEntity, createGoal, createCapabilityRequirement, createAmbiguity } from "./contracts.ts";
export { createInteractionInterpretation, interpretationRequiresDecision } from "./interpretation.ts";
export { classifyDeterministicIntent, listDeterministicIntentRules, DETERMINISTIC_CLASSIFIER_VERSION, DEFAULT_INTENT_THRESHOLD, DEFAULT_AMBIGUITY_MARGIN } from "./deterministic-intent-classifier.ts";
export { createInteractionPresentationIntent } from "./presentation-intent.ts";
export { createConversationState, createJourneyState } from "./state.ts";
export { createConversationStateRuntime, CONVERSATION_STATE_RUNTIME_SCHEMA, CONVERSATION_STATE_MODULE_ID, CONVERSATION_STATE_COLLECTIONS } from "./conversation-state-runtime.ts";
export { createZeroInteraction, ZERO_INTERACTION_SCHEMA } from "./zero-interaction.ts";
export { zeroChatEventFromRuntime, ZERO_RUNTIME_EVENT_SCHEMA } from "./zero-runtime-events.ts";
export { createZeroAuthorityRequest, dispatchZeroAuthorityRequest, assertZeroOfflineExecutionBoundary, ZERO_AUTHORITY_BRIDGE_SCHEMA } from "./zero-authority-bridge.ts";
export const RUNTIME_ID = "interaction-engine";
export const RUNTIME_NAME = "Interaction Engine";
export const RUNTIME_KIND = "intent";
export const RUNTIME_PURPOSE = "Owns understanding, conversation, journeys, wizards and PresentationIntent; never grants execution authority.";
export const AUTHORITY_CONFERRED_BY_ACTIVATION = false;
export function createInteractionEngineEnvelope(input) { const envelope = freezeEnvelope(input); return Object.freeze({ ...envelope, runtime_id: RUNTIME_ID, runtime_kind: RUNTIME_KIND, authority_conferred_by_activation: false }); }
export const runtimeDescriptor = Object.freeze({ id: RUNTIME_ID, name: RUNTIME_NAME, kind: RUNTIME_KIND, purpose: RUNTIME_PURPOSE, authority_conferred_by_activation: AUTHORITY_CONFERRED_BY_ACTIVATION });
export { createJourneyRuntime, createJourneyDefinition, JOURNEY_RUNTIME_SCHEMA, JOURNEY_DEFINITION_SCHEMA, JOURNEY_INSTANCE_SCHEMA, JOURNEY_COLLECTION, JOURNEY_MODULE_ID } from './journey-runtime.ts';
export { createWizardRuntime, createWizardDefinition, WIZARD_RUNTIME_SCHEMA, WIZARD_DEFINITION_SCHEMA, WIZARD_SESSION_SCHEMA, WIZARD_COLLECTION, WIZARD_MODULE_ID } from './wizard-runtime.ts';
export { validatePresentationMetadata } from './presentation-guard.ts';
export { presentWizardSession } from './generated-ui-presenter.ts';
export { renderWizardConversational, renderWizardStructured, renderWizardHybrid } from './wizard-renderers.ts';
export { assertGovernedWizardCompletion, mapWizardCompletionToCommand } from './governed-completion.ts';
export { createVectorClock, tickVectorClock, mergeVectorClocks, compareVectorClocks, resolveCausalInteractionState, createBehavioralMemory } from './local-intelligence.ts';
export { createTemporalIntelligence, createPredictiveCompletion, createAdaptiveReweighting } from './adaptive-intelligence.ts';
export { routeInteractionCapability, createGovernedCapabilityIntent, dispatchGovernedCapabilityIntent } from './capability-intent-bridge.ts';
export { createInteractionOfflineCommandBridge } from './offline-command-bridge.ts';
export { createInteractionTemplateDefinition, createInteractionTemplateRuntime, INTERACTION_TEMPLATE_SCHEMA, INTERACTION_TEMPLATE_RUNTIME_SCHEMA } from './template-runtime.ts';
export { createQuestionResolver } from './question-resolver.ts';
export { createInteractionEventBridge } from './interaction-event-bridge.ts';
export { assertInteractionSecurityBoundary, assertInteractionReplayBoundary, assertInteractionPresentationBoundary, assertInteractionSurfaceTransition } from './security-boundary-hardening.ts';
