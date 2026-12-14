/**
 * Reading facts and checking conditions. Pure and deterministic: no model, no I/O.
 */
import type { Condition, Scalar } from './types.ts';

export const FIELD_PATH_RE = /^[a-z][a-zA-Z0-9_]*(?:\.[a-zA-Z][a-zA-Z0-9_]*){0,3}$/;
const BLOCKED_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);

/** Reads a dotted path from a plain object. Returns undefined for anything missing or not plain data. */
export function readPath(source: unknown, path: string): unknown {
  let cursor: unknown = source;
  for (const segment of path.split('.')) {
    if (BLOCKED_SEGMENTS.has(segment)) return undefined;
    if (cursor === null || typeof cursor !== 'object' || Array.isArray(cursor)) return undefined;
    if (!Object.prototype.hasOwnProperty.call(cursor, segment)) return undefined;
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

function isScalar(v: unknown): v is Scalar {
  return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
}

/** One condition against a scope of { ...facts, steps }. Unknown or mistyped values never pass. */
export function checkCondition(scope: unknown, condition: Condition): boolean {
  const actual = readPath(scope, condition.field);
  const expected = condition.value;
  switch (condition.op) {
    case 'exists':
      return actual !== undefined && actual !== null;
    case 'missing':
      return actual === undefined || actual === null;
    case 'eq':
      return isScalar(actual) && actual === expected;
    case 'ne':
      return isScalar(actual) && actual !== expected;
    case 'in':
      return isScalar(actual) && Array.isArray(expected) && expected.includes(actual);
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (typeof actual !== 'number' || typeof expected !== 'number' || !Number.isFinite(actual)) return false;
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
