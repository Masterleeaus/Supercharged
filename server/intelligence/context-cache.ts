/** Ephemeral context projections only. Callers must verify live identity, permissions and revisions before every access. */
export interface ContextKey {
  readonly companyId: string;
  readonly actorId: string;
  readonly permissionRevision: string;
  readonly recordId: string;
  readonly recordRevision: string;
  readonly purpose: string;
  readonly field: string;
}
export type ContextValue = string | number | boolean | null;
export interface ContextProjection {
  readonly value: ContextValue;
  readonly expiresAt: number;
}
const fields = ["companyId", "actorId", "permissionRevision", "recordId", "recordRevision", "purpose", "field"] as const;
const id = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const instant = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
function serialize(key: ContextKey): string | null {
  if (!key || typeof key !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(key))) return null;
  if (Reflect.ownKeys(key).length !== fields.length) return null;
  const parts: string[] = [];
  for (const field of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(key, field);
    if (!descriptor || !Object.hasOwn(descriptor, "value") || !id(descriptor.value)) return null;
    parts.push(descriptor.value);
  }
  return JSON.stringify(parts);
}
function validValue(value: unknown): value is ContextValue {
  return value === null || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && value.length <= 2048);
}
interface Entry extends ContextProjection { readonly companyId: string; readonly actorId: string }
export class ScopedContextCache {
  private readonly entries = new Map<string, Entry>();
  private lastNow = 0;
  constructor(private readonly capacity = 128, private readonly maxTtlMs = 30_000) {
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 1024 || !Number.isInteger(maxTtlMs) || maxTtlMs < 1 || maxTtlMs > 300_000) throw new Error("INVALID_CONTEXT_CACHE_LIMITS");
  }
  private advance(now: number): boolean {
    if (!instant(now) || now < this.lastNow) {
      this.entries.clear();
      return false;
    }
    this.lastNow = now;
    for (const [key, entry] of this.entries) if (entry.expiresAt <= now) this.entries.delete(key);
    return true;
  }
  get(key: ContextKey, now: number): ContextProjection | undefined {
    if (!this.advance(now)) return undefined;
    const serialized = serialize(key);
    if (serialized === null) return undefined;
    const entry = this.entries.get(serialized);
    if (!entry) return undefined;
    this.entries.delete(serialized);
    this.entries.set(serialized, entry);
    return Object.freeze({ value: entry.value, expiresAt: entry.expiresAt });
  }
  set(key: ContextKey, value: ContextValue, sourceExpiresAt: number, now: number): boolean {
    if (!this.advance(now)) return false;
    const serialized = serialize(key);
    if (serialized === null || !validValue(value) || !instant(sourceExpiresAt) || sourceExpiresAt <= now) return false;
    const expiresAt = Math.min(sourceExpiresAt, now + this.maxTtlMs);
    if (!instant(expiresAt)) return false;
    this.entries.delete(serialized);
    // Extract from the already validated snapshot, not from live input getters.
    const [companyId, actorId] = JSON.parse(serialized) as [string, string];
    this.entries.set(serialized, { companyId, actorId, value, expiresAt });
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    return true;
  }
  /** Role/membership revocation: invalidate the actor within the affected company. */
  invalidateActor(companyId: string, actorId: string): void {
    if (!id(companyId) || !id(actorId)) return;
    for (const [key, entry] of this.entries) if (entry.companyId === companyId && entry.actorId === actorId) this.entries.delete(key);
  }
  /** Canonical record change: conservative company-wide invalidation. */
  invalidateCompany(companyId: string): void {
    if (!id(companyId)) return;
    for (const [key, entry] of this.entries) if (entry.companyId === companyId) this.entries.delete(key);
  }
  clear(): void { this.entries.clear(); }
}
