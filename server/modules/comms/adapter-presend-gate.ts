/**
 * Runs the shared pre-send gate for a provider adapter (issues #551, #552, #553, #554).
 *
 * Every adapter calls this as the last step before it opens the send audit and calls the provider:
 *   - allowed: the adapter goes on to the provider;
 *   - blocked: the block is recorded through gate.recordBlock and the adapter refuses with the reason;
 *   - the gate or its record throws: the adapter refuses with 'gate_error' (fail closed).
 * A blocked or failed check never reaches the provider, and nothing here retries.
 */
import type { PreSendBlockReason, PreSendCheck, PreSendGate, PreSendSurface } from './presend-gate.ts';

export interface AdapterGateOptions {
  /** Shared pre-send gate. Production wiring must pass it; tests and legacy callers may leave it out. */
  gate?: PreSendGate;
  /** Surface recorded with a block. Defaults to 'inbox'. */
  gateSurface?: PreSendSurface;
}

export type AdapterGateOutcome = { ok: true } | { ok: false; reason: PreSendBlockReason };

/** Staff id, agent id or 'system' when the caller gave none. */
export function gateActorId(actorId: unknown): string {
  return typeof actorId === 'string' && actorId.trim() !== '' ? actorId : 'system';
}

export async function runAdapterPreSendGate(
  options: AdapterGateOptions,
  check: Omit<PreSendCheck, 'surface' | 'actorId'> & { actorId?: unknown },
): Promise<AdapterGateOutcome> {
  if (!options.gate) return { ok: true };
  const surface = options.gateSurface ?? 'inbox';
  const actorId = gateActorId(check.actorId);
  const input: PreSendCheck = { ...check, surface, actorId };
  let decision;
  try {
    decision = await options.gate.check(input);
  } catch {
    return { ok: false, reason: 'gate_error' };
  }
  if (decision && decision.allowed === true) return { ok: true };
  const reason: PreSendBlockReason = decision && decision.allowed === false ? decision.reason : 'gate_error';
  try {
    await options.gate.recordBlock({ companyId: check.companyId, channel: check.channel, surface, actorId }, reason);
  } catch {
    return { ok: false, reason: 'gate_error' };
  }
  return { ok: false, reason };
}
