/**
 * Reading facts and checking conditions. Pure and deterministic: no model, no I/O.
 */
import type { Condition, Scalar } from './types.ts';

export const FIELD_PATH_RE = /^[a-z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*){0,3}$/;
const BLOCKED_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);

type Lookup = { valid: true; value: unknown } | { valid: false };

/** Distinguish absent facts from invalid traversal; invalid data must not satisfy even `missing`. */
function lookup(source: unknown, path: string): Lookup {
  if (typeof path !== 'string' || path.length > 256 || !FIELD_PATH_RE.test(path)) return { valid: false };
  const segments = path.split('.');
  if (segments.some((segment) => BLOCKED_SEGMENTS.has(segment))) return { valid: false };
  let cursor: unknown = source;
  for (const segment of segments) {
    if (cursor === undefined || cursor === null) return { valid: true, value: undefined };
    if (typeof cursor !== 'object' || Array.isArray(cursor)) return { valid: false };
    const prototype = Object.getPrototypeOf(cursor);
    if (prototype !== Object.prototype && prototype !== null) return { valid: false };
    const descriptor = Object.getOwnPropertyDescriptor(cursor, segment);
    if (!descriptor) return segment in cursor ? { valid: false } : { valid: true, value: undefined };
    if (!Object.prototype.hasOwnProperty.call(descriptor, 'value')) return { valid: false };
    cursor = descriptor.value;
  }
  return { valid: true, value: cursor };
}

/** Reads own data properties from plain objects without invoking accessors. */
export function readPath(source: unknown, path: string): unknown {
  const result = lookup(source, path);
  return result.valid ? result.value : undefined;
}

function isScalar(v: unknown): v is Scalar {
  return typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean';
}

/** One condition against a scope of { ...facts, steps }. Unknown or mistyped values never pass. */
export function checkCondition(scope: unknown, condition: Condition): boolean {
  const result = lookup(scope, condition.field);
  if (!result.valid) return false;
  const actual = result.value;
  const expected = condition.value;
  switch (condition.op) {
    case 'exists':
      return actual !== undefined && actual !== null && (typeof actual !== 'number' || Number.isFinite(actual));
    case 'missing':
      return actual === undefined || actual === null;
    case 'eq':
      return isScalar(actual) && isScalar(expected) && actual === expected;
    case 'ne':
      return isScalar(actual) && isScalar(expected) && typeof actual === typeof expected && actual !== expected;
    case 'in':
      return isScalar(actual) && Array.isArray(expected) && expected.every(isScalar) && expected.includes(actual);
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (typeof actual !== 'number' || typeof expected !== 'number' || !Number.isFinite(actual) || !Number.isFinite(expected)) return false;
      if (condition.op === 'gt') return actual > expected;
      if (condition.op === 'gte') return actual >= expected;
      if (condition.op === 'lt') return actual < expected;
      return actual <= expected;
    }
    default:
      return false;
  }
}

export function checkAll(scope: unknown, conditions: readonly Condition[] | undefined): boolean {
  return (conditions ?? []).every((c) => checkCondition(scope, c));
}
