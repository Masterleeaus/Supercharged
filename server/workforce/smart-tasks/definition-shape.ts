/**
 * Bounded data-only preflight for untrusted Smart Task proposals before schema validation.
 * Rejects accessors, inherited data, ambiguous JSON values and excessive nesting without reading getters.
 */
export function definitionShapeError(input: unknown): { path: string; message: string } | undefined {
  const ancestors = new WeakSet<object>();
  let nodes = 0;
  const invalid = (path: string, message: string) => ({ path, message });
  function visit(value: unknown, path: string, depth: number): ReturnType<typeof definitionShapeError> {
    if (++nodes > 4096 || depth > 12) return invalid(path, 'definition exceeds data size or nesting limit');
    if (typeof value === 'string') return value.length > 4096 ? invalid(path, 'text exceeds data size limit') : undefined;
    if (typeof value === 'boolean' || value === null) return undefined;
    if (typeof value === 'number') return Number.isFinite(value) ? undefined : invalid(path, 'needs a finite number');
    if (typeof value !== 'object') return invalid(path, 'must contain JSON data only');
    if (ancestors.has(value)) return invalid(path, 'cyclic definition data');
    const array = Array.isArray(value);
    const proto = Object.getPrototypeOf(value);
    if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) {
      return invalid(path, 'must contain plain objects and arrays');
    }
    ancestors.add(value);
    const keys = Reflect.ownKeys(value);
    if (keys.length > 100) return invalid(path, 'too many fields or array items');
    if (array && keys.length !== value.length + 1) return invalid(path, 'must be a dense array without extra fields');
    for (const key of keys) {
      if (array && key === 'length') continue;
      if (typeof key !== 'string' || key.length > 200 || ['__proto__', 'constructor', 'prototype'].includes(key)) {
        return invalid(path, 'invalid definition field name');
      }
      if (array && (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length)) {
        return invalid(path, 'must be a dense array without extra fields');
      }
      const next = array ? path + '[' + key + ']' : path ? path + '.' + key : key;
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) return invalid(next, 'must be an own enumerable data field');
      // Optional object fields may be omitted by JSON serialization, but array holes/undefined may not.
      if (!array && descriptor.value === undefined) continue;
      const error = visit(descriptor.value, next, depth + 1);
      if (error) return error;
    }
    ancestors.delete(value);
    return undefined;
  }
  try {
    return visit(input, '', 0);
  } catch {
    return invalid('', 'definition could not be inspected as plain data');
  }
}
