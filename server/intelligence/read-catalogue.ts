/** Read-only view of the existing registry, not a second registry or authorization. */
export interface ReadCapabilityDescription {
  readonly name: string;
  readonly requiredSlots: readonly string[];
}
export interface ReadDescriptionSource {
  describeRead?(name: string): ReadCapabilityDescription | null;
}
export interface ScopedReadBinding {
  readonly name: string;
  readonly aliases: readonly string[];
}
const blocked = new Set(['__proto__', 'prototype', 'constructor', 'companyid', 'company_id', 'tenantid', 'tenant_id', 'tenant', 'actorid', 'actor_id']);
const identifier = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_.:-]{0,127}$/.test(v) && !v.toLowerCase().split(/[.:]/).some(p => blocked.has(p));
function own(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object') return undefined;
  const d = Object.getOwnPropertyDescriptor(value, key);
  return d && Object.hasOwn(d, 'value') ? d.value : undefined;
}
/** Called by the real registry. Missing access, elevated risk and non-scalar schemas are excluded. */
export function describeScalarRead(definition: unknown): ReadCapabilityDescription | null {
  const name = own(definition, 'id'), schema = own(definition, 'schema');
  const category = own(definition, 'category');
  if (!identifier(name) || name !== name.toLowerCase() || own(definition, 'access') !== 'read' || own(definition, 'risk') !== 'low' || (category !== undefined && category !== 'other') || typeof own(definition, 'handler') !== 'function') return null;
  if (!schema || typeof schema !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(schema))) return null;
  const keys = Reflect.ownKeys(schema);
  if (keys.length > 32) return null;
  const requiredSlots: string[] = [];
  for (const key of keys) {
    if (!identifier(key)) return null;
    const rule = own(schema, key), type = own(rule, 'type'), required = own(rule, 'required');
    if (!['string', 'number', 'boolean'].some(t => t === type) || (required !== undefined && typeof required !== 'boolean')) return null;
    if (required === true) requiredSlots.push(key);
  }
  return Object.freeze({ name, requiredSlots: Object.freeze(requiredSlots.sort()) });
}
/** Caller supplies only explicitly permitted AND verified mounted read bindings from current server state.
 * Registry presence alone does not prove a handler is implemented, canonical, or authorized.
 * The returned aliases/slots only prepare requests; recheck native policy and evidence before any read. */
export function projectReadCatalogue(registry: ReadDescriptionSource, bindings: readonly ScopedReadBinding[]): readonly (ReadCapabilityDescription & ScopedReadBinding)[] {
  if (!registry || typeof registry.describeRead !== 'function' || !Array.isArray(bindings) || bindings.length > 128) return [];
  const result: (ReadCapabilityDescription & ScopedReadBinding)[] = [];
  const seen = new Set<string>();
  for (const binding of bindings) {
    const name = own(binding, 'name'), aliases = own(binding, 'aliases');
    if (!identifier(name) || name !== name.toLowerCase() || seen.has(name) || !Array.isArray(aliases) || aliases.length > 16) return [];
    const copy: string[] = [];
    for (let i = 0; i < aliases.length; i++) {
      const alias = own(aliases, String(i));
      if (typeof alias !== 'string' || alias.length < 1 || alias.length > 256 || !alias.trim() || /[\p{Cc}\p{Cf}]/u.test(alias)) return [];
      copy.push(alias);
    }
    seen.add(name);
    const description = registry.describeRead(name);
    if (!description || description.name !== name) continue;
    result.push(Object.freeze({ name, aliases: Object.freeze(copy), requiredSlots: Object.freeze([...description.requiredSlots]) }));
  }
  return Object.freeze(result);
}
