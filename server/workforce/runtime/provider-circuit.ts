/**
 * Provider circuit breaker.
 *
 * Ported from the Model Council engine (Workforce-Source/port/assistant/
 * model-council-v1.0.0-rc.2, System/Resilience/ProviderCircuitBreaker.php).
 *
 * After `failureThreshold` failures in a row a provider is skipped for
 * `cooldownMs`. When the cooldown ends, calls are let through again as probes,
 * but the failure count is kept until a success proves the provider is back,
 * so one more failure opens the circuit again at once.
 *
 * What native already has: server/services/ai-runtime/failover.ts tries the next
 * provider when a call fails, but forgets the outage straight away, so every new
 * request waits on the dead provider first. Nothing in the workforce runtime
 * remembers an outage across calls.
 *
 * Changes from the donor: keyed by a provider id the caller picks (the donor keyed
 * by URL host), state is in memory per server process (the donor used the Laravel
 * cache), and the clock is injected for tests. Recording never throws, as in the
 * donor: telemetry must not cause a second outage.
 *
 * Standalone. Wiring it into model-provider.ts or failover.ts is left to the
 * lane that owns the model connection (#710, #474).
 */

export interface CircuitState {
  failures: number;
  openUntilMs: number;
  updatedAtMs: number;
}

export interface ProviderCircuitOptions {
  failureThreshold?: number;
  cooldownMs?: number;
  now?: () => number;
}

export class ProviderCircuitBreaker {
  private readonly threshold: number;
  private readonly cooldownMs: number;
  private readonly now: () => number;
  private readonly states = new Map<string, CircuitState>();

  constructor(options: ProviderCircuitOptions = {}) {
    this.threshold = Math.max(1, Math.trunc(options.failureThreshold ?? 3));
    this.cooldownMs = Math.max(1, Math.trunc(options.cooldownMs ?? 60_000));
    this.now = options.now ?? Date.now;
  }

  private key(provider: string): string {
    return provider.trim().toLowerCase();
  }

  /** True when a call to this provider may go ahead now. An empty id is always allowed. */
  allows(provider: string): boolean {
    const key = this.key(provider);
    if (key === "") return true;
    const state = this.states.get(key);
    if (!state || state.openUntilMs <= 0) return true;
    return state.openUntilMs <= this.now();
  }

  recordSuccess(provider: string): void {
    const key = this.key(provider);
    if (key !== "") this.states.delete(key);
  }

  recordFailure(provider: string): void {
    try {
      const key = this.key(provider);
      if (key === "") return;
      const now = this.now();
      const prior = this.states.get(key);
      const failures = Math.max(0, prior?.failures ?? 0) + 1;
      const openUntilMs = failures >= this.threshold ? now + this.cooldownMs : prior?.openUntilMs ?? 0;
      this.states.set(key, { failures, openUntilMs, updatedAtMs: now });
    } catch {
      // Never let circuit bookkeeping break the provider call path.
    }
  }

  /** A copy of the provider's state, or null when it has none. */
  state(provider: string): CircuitState | null {
    const state = this.states.get(this.key(provider));
    return state ? { ...state } : null;
  }

  /** Keeps only the providers whose circuit is closed or whose cooldown has ended, in order. */
  filterAllowed<T>(providers: readonly T[], idOf: (provider: T) => string): T[] {
    return providers.filter((provider) => this.allows(idOf(provider)));
  }
}
