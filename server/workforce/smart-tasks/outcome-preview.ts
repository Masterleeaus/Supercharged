/**
 * Read-only preview for the single outcome settings surface (#732).
 * Readiness must be resolved by the server from mounted ports, not from the
 * submitted task. This is never permission to activate or run a definition.
 */
import { actionSpec } from './actions.ts';
import { validateSmartTask } from './validate.ts';
import type { SmartTaskDefinition } from './types.ts';

export interface OutcomePreviewReadiness {
  boundActions?: readonly string[];
  triggerReady?: boolean;
  modelReady?: boolean;
  approvalReady?: boolean;
}

export function previewOutcomeSettings(definition: SmartTaskDefinition, readiness: OutcomePreviewReadiness = {}) {
  if (!validateSmartTask(definition).ok) throw new TypeError('Invalid Smart Task definition');
  if (['companyId', 'ownerUserId', 'state', 'templateId'].some(key => Object.hasOwn(definition, key))) {
    throw new TypeError('Preview requires a definition without execution authority');
  }
  const bound = new Set(readiness.boundActions ?? []);
  const action = (id: string) => {
    const spec = actionSpec(id);
    if (!spec) throw new TypeError('Unknown Smart Task action');
    const approvalRequired = spec.risk === 'approval';
    const reason = !bound.has(id) ? 'This action is not connected.' :
      approvalRequired && readiness.approvalReady !== true ? 'The approval process is not connected.' : null;
    return { description: spec.description, approvalRequired, available: reason === null, reason };
  };
  const steps = definition.steps.map(step => {
    if (step.kind === 'action') return { id: step.id, conditional: !!step.when?.length, ...action(step.action) };
    if (step.kind === 'ai') {
      const available = readiness.modelReady === true;
      return { id: step.id, conditional: !!step.when?.length, description: 'Interpret information when needed.',
        approvalRequired: false, available, reason: available ? null : 'AI interpretation is not connected.' };
    }
    return { id: step.id, conditional: true, description: 'Stop when the specified checks are met.',
      approvalRequired: false, available: true, reason: null };
  });
  const escalation = action(definition.escalation.action);
  const triggerAvailable = readiness.triggerReady === true;
  return {
    id: definition.id, version: definition.version, name: definition.name, objective: definition.objective,
    steps, escalation, triggerAvailable,
    triggerReason: triggerAvailable ? null : 'The starting event or schedule is not connected.',
    dependenciesAvailable: triggerAvailable && escalation.available && steps.every(step => step.available),
    requiresConfirmation: true,
  };
}
