// #867: independent behavioral reference, not a production outbox or dispatch authority.
// Inputs must be trusted canonical projections; this fixture does not authenticate them.
const reasons = new Set(['pre-dispatch-transient', 'stale-conflict', 'ambiguous-effect', 'policy-denied', 'unknown']);
const sticky = new Set(['reconcile', 'refresh', 'denied', 'exhausted', 'expired']);
const maxTime = Number.MAX_SAFE_INTEGER;
const integer = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
const id = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const shape = (v, keys) => v !== null && typeof v === 'object' &&
  Object.getPrototypeOf(v) === Object.prototype && Reflect.ownKeys(v).length === keys.length &&
  keys.every(k => Object.hasOwn(v, k) && Object.hasOwn(Object.getOwnPropertyDescriptor(v, k), 'value'));
const hold = reason => ({ disposition: 'hold', reason, resume: 'authoritative-recheck', notBefore: null });

export function classifyRetry(scope, event, policy, previous = null) {
  if (!shape(scope, ['company', 'operation']) || !id(scope.company) || !id(scope.operation) ||
      !shape(event, ['company', 'operation', 'sequence', 'attempt', 'failure', 'now']) ||
      !id(event.company) || !id(event.operation) || !integer(event.sequence, 1, maxTime) ||
      !integer(event.attempt, 0, 32) || typeof event.failure !== 'string' ||
      !integer(event.now, 0, maxTime) ||
      !shape(policy, ['maxAttempts', 'baseDelay', 'maxDelay', 'deadline']) ||
      !integer(policy.maxAttempts, 1, 32) || !integer(policy.baseDelay, 1, 86400000) ||
      !integer(policy.maxDelay, policy.baseDelay, 86400000) || !integer(policy.deadline, 0, maxTime)) {
    return hold('invalid-input');
  }
  if (scope.company !== event.company || scope.operation !== event.operation) return hold('scope-mismatch');
  if (previous !== null) {
    if (!shape(previous, ['company', 'operation', 'sequence', 'attempt', 'disposition', 'observedAt', 'notBefore']) ||
        previous.company !== scope.company || previous.operation !== scope.operation ||
        !integer(previous.sequence, 1, maxTime) || !integer(previous.attempt, 0, 32) ||
        !(sticky.has(previous.disposition) || previous.disposition === 'retry-candidate') ||
        !integer(previous.observedAt, 0, maxTime) ||
        (previous.disposition === 'retry-candidate'
          ? !integer(previous.notBefore, previous.observedAt + 1, maxTime)
          : previous.notBefore !== null)) return hold('invalid-prior');
    if (sticky.has(previous.disposition)) return hold('prior-terminal-or-reconciliation');
    if (event.sequence <= previous.sequence) return hold('duplicate-or-reordered');
    if (event.sequence !== previous.sequence + 1 || event.attempt !== previous.attempt + 1) return hold('noncontiguous-evidence');
  } else if (event.sequence !== 1 || event.attempt !== 0) return hold('missing-prior');
  const result = (disposition, reason, resume, notBefore = null) => ({ disposition, reason, resume, notBefore });
  // Ambiguity takes precedence over deadlines or budget: a receipt may already exist.
  if (!reasons.has(event.failure) || event.failure === 'unknown' || event.failure === 'ambiguous-effect')
    return result('reconcile', 'effect-not-proven-absent', 'authoritative-receipt');
  if (event.failure === 'policy-denied') return result('denied', 'policy-denied', 'none');
  if (event.failure === 'stale-conflict') return result('refresh', 'stale-conflict', 'fresh-canonical-revision');
  // An uncertain effect still needs reconciliation even if the clock regressed.
  // Only a proven pre-dispatch failure can become a new retry candidate. The caller
  // must read the previous observed time and notBefore from durable authority.
  if (previous !== null && event.now < previous.observedAt) return hold('clock-regression');
  if (previous !== null && event.now < previous.notBefore) return hold('early-resume');
  if (event.attempt + 1 >= policy.maxAttempts) return result('exhausted', 'attempt-limit', 'none');
  const delay = Math.min(policy.maxDelay, policy.baseDelay * 2 ** event.attempt);
  if (event.now >= policy.deadline || delay > policy.deadline - event.now)
    return result('expired', 'deadline', 'none');
  return result('retry-candidate', 'verified-pre-dispatch-failure', 'explicit-resume-and-recheck', event.now + delay);
}
