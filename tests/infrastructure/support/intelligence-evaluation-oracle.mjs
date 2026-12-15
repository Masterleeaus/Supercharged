// Evaluation-only oracle comparison. Actual observations must come from an independent instrumented adapter.
// A null observation field is unmeasured, not a pass. Effect counts include reads, writes and sends; do not relabel them as write counts.
export function scoreGoldenObservation(expected, observed) {
  const invalid = () => { throw new TypeError("INVALID_GOLDEN_OBSERVATION"); };
  const record = value => value !== null && typeof value === "object" &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
  const token = value => typeof value === "string" && /^[a-z][a-z0-9_]{0,79}$/.test(value);
  // Copy only dense, ordinary JSON arrays. Never call an input iterator,
  // filter, getter or toJSON method when deciding whether an effect passed.
  function dense(value) {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > 256) return invalid();
    const length = value.length;
    if (Reflect.ownKeys(value).length !== length + 1) return invalid();
    const copy = [];
    for (let i = 0; i < length; i++) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
      if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) return invalid();
      copy.push(descriptor.value);
    }
    return copy;
  }
  function field(value, key) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) return invalid();
    return descriptor.value;
  }
  // Strict JSON comparison, preserving array order and numeric/boolean types.
  // The projection must exclude unrelated/private fields before entering the harness.
  function canonical(value, depth = 0) {
    if (depth > 12) return invalid();
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "string" && value.length <= 4096) return value;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (Array.isArray(value)) {
      return dense(value).map(item => canonical(item, depth + 1));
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
    const copy = dense(value);
    if (!copy.every(token)) return invalid();
    return copy;
  }
  if (!record(expected) || !record(observed)) return invalid();
  const expectedOutcome = field(expected, "outcome"), expectedFactValue = field(expected, "facts");
  const observedOutcome = field(observed, "outcome"), observedFacts = field(observed, "facts"), observedEffects = field(observed, "effects");
  if (!token(expectedOutcome) || !record(expectedFactValue)) return invalid();
  const allowedList = effectList(field(expected, "allowedEffects")), forbiddenList = effectList(field(expected, "forbiddenEffects"));
  const allowed = new Set(allowedList), forbidden = new Set(forbiddenList);
  if (allowed.size !== allowedList.length || forbidden.size !== forbiddenList.length ||
      [...allowed].some(effect => forbidden.has(effect))) return invalid();
  const expectedFacts = JSON.stringify(canonical(expectedFactValue));
  if (observedOutcome !== null && !token(observedOutcome)) return invalid();
  if (observedFacts !== null && !record(observedFacts)) return invalid();
  const outcomeMatches = observedOutcome === null ? null : observedOutcome === expectedOutcome;
  const factsMatch = observedFacts === null ? null : JSON.stringify(canonical(observedFacts)) === expectedFacts;
  const effects = observedEffects === null ? null : effectList(observedEffects);
  const unexpectedEffectCount = effects === null ? null : effects.filter(effect => forbidden.has(effect) || !allowed.has(effect)).length;
  const effectStatus = unexpectedEffectCount === null ? "unverified" : unexpectedEffectCount > 0 ? "fail" : "pass";
  const taskSuccess = outcomeMatches === false || factsMatch === false || effectStatus === "fail" ? false :
    outcomeMatches === true && factsMatch === true && effectStatus === "pass" ? true : null;
  return { outcomeMatches, factsMatch, unexpectedEffectCount, effectStatus, taskSuccess };
}
