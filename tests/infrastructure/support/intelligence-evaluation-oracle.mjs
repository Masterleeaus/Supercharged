// Evaluation-only oracle comparison. Actual observations must come from an independent instrumented adapter.
// A null observation field is unmeasured, not a pass. Effect counts include reads, writes and sends; do not relabel them as write counts.
export function scoreGoldenObservation(expected, observed) {
  const invalid = () => { throw new TypeError("INVALID_GOLDEN_OBSERVATION"); };
  const record = value => value !== null && typeof value === "object" &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
  const token = value => typeof value === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(value);
  // Strict JSON comparison, preserving array order and numeric/boolean types.
  // The projection must exclude unrelated/private fields before entering the harness.
  function canonical(value, depth = 0) {
    if (depth > 12) return invalid();
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "string" && value.length <= 4096) return value;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (Array.isArray(value)) {
      if (value.length > 256 || Object.keys(value).length !== value.length) return invalid();
      return Array.from(value, item => canonical(item, depth + 1));
    }
    if (!record(value)) return invalid();
    const keys = Reflect.ownKeys(value);
    if (keys.length > 128 || keys.some(key => typeof key !== "string" || key.length > 128)) return invalid();
    return Object.fromEntries(keys.sort().map(key => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) return invalid();
      return [key, canonical(descriptor.value, depth + 1)];
    }));
  }
  function effectList(value) {
    if (!Array.isArray(value) || value.length > 256 || !Array.from(value).every(token)) return invalid();
    return value;
  }
  if (!record(expected) || !record(observed) || !token(expected.outcome) || !record(expected.facts)) return invalid();
  const allowed = new Set(effectList(expected.allowedEffects));
  const forbidden = new Set(effectList(expected.forbiddenEffects));
  if (allowed.size !== expected.allowedEffects.length || forbidden.size !== expected.forbiddenEffects.length ||
      [...allowed].some(effect => forbidden.has(effect))) return invalid();
  const expectedFacts = JSON.stringify(canonical(expected.facts));
  if (observed.outcome !== null && !token(observed.outcome)) return invalid();
  if (observed.facts !== null && !record(observed.facts)) return invalid();
  const outcomeMatches = observed.outcome === null ? null : observed.outcome === expected.outcome;
  const factsMatch = observed.facts === null ? null : JSON.stringify(canonical(observed.facts)) === expectedFacts;
  const effects = observed.effects === null ? null : effectList(observed.effects);
  const unexpectedEffectCount = effects === null ? null : effects.filter(effect => forbidden.has(effect) || !allowed.has(effect)).length;
  const effectStatus = unexpectedEffectCount === null ? "unverified" : unexpectedEffectCount > 0 ? "fail" : "pass";
  const taskSuccess = outcomeMatches === false || factsMatch === false || effectStatus === "fail" ? false :
    outcomeMatches === true && factsMatch === true && effectStatus === "pass" ? true : null;
  return { outcomeMatches, factsMatch, unexpectedEffectCount, effectStatus, taskSuccess };
}
