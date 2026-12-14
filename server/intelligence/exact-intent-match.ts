/** Exact, deterministic request recognition only. The server-owned capability catalogue
 * supplies definitions already scoped to the actor; a match does not authorize execution.
 * No substring/fuzzy matching, slot inference, model calls or side effects. */
export interface IntentAliasDefinition {
  readonly name: string;
  readonly aliases: readonly string[];
}
export type ExactIntentMatch =
  | { readonly kind: "matched"; readonly name: string }
  | { readonly kind: "ambiguous"; readonly candidates: readonly string[] }
  | { readonly kind: "unmatched" }
  | { readonly kind: "invalid" };

const MAX_DEFINITIONS = 128;
const MAX_ALIASES = 16;
const MAX_TEXT = 256;
const RESERVED = new Set(["__proto__", "prototype", "constructor"]);

function normalize(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_TEXT) return null;
  // Reject control/format characters rather than silently stripping hidden instructions.
  // Only ordinary spaces are collapsed. Punctuation and non-ASCII letters remain distinct.
  if (/[\p{Cc}\p{Cf}]/u.test(value)) return null;
  const result = value.normalize("NFC").replace(/ +/g, " ").trim().toLowerCase();
  return result.length > 0 && result.length <= MAX_TEXT ? result : null;
}

function own(value: unknown, key: string): unknown {
  if (!value || typeof value !== "object") return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && Object.hasOwn(descriptor, "value") ? descriptor.value : undefined;
}

export function matchExactIntent(text: unknown, definitions: readonly IntentAliasDefinition[]): ExactIntentMatch {
  const query = normalize(text);
  if (query === null || !Array.isArray(definitions) || definitions.length > MAX_DEFINITIONS) return { kind: "invalid" };
  const candidates = new Set<string>();
  const names = new Set<string>();
  for (let index = 0; index < definitions.length; index++) {
    const item = own(definitions, String(index));
    const name = own(item, "name");
    const aliases = own(item, "aliases");
    if (typeof name !== "string" || !/^[a-z][a-z0-9_.:-]{0,127}$/.test(name) ||
        name.split(/[.:]/).some(part => RESERVED.has(part)) || names.has(name) ||
        !Array.isArray(aliases) || aliases.length > MAX_ALIASES) return { kind: "invalid" };
    names.add(name);
    if (query === name) candidates.add(name);
    for (let aliasIndex = 0; aliasIndex < aliases.length; aliasIndex++) {
      const alias = normalize(own(aliases, String(aliasIndex)));
      if (alias === null) return { kind: "invalid" };
      if (alias === query) candidates.add(name);
    }
  }
  const matches = [...candidates].sort();
  if (matches.length === 0) return { kind: "unmatched" };
  if (matches.length !== 1) return { kind: "ambiguous", candidates: Object.freeze(matches) };
  return { kind: "matched", name: matches[0] };
}
