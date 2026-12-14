import type { Scalar } from './types.ts';

/** Compare a freshly resolved input with the server-owned approval snapshot. No coercion or getters. */
export function sameApprovalInput(expected: unknown, actual: Readonly<Record<string, Scalar>>): boolean {
  if (expected === null || typeof expected !== 'object' || Array.isArray(expected)) return false;
  const proto = Object.getPrototypeOf(expected);
  if (proto !== null && proto !== Object.prototype) return false;
  const keys = Reflect.ownKeys(expected);
  if (keys.length !== Object.keys(actual).length) return false;
  return keys.every((key) => {
    if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(actual, key)) return false;
    const descriptor = Object.getOwnPropertyDescriptor(expected, key);
    if (!descriptor || !descriptor.enumerable || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) return false;
    const value = descriptor.value;
    return (typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) && value === actual[key];
  });
}
