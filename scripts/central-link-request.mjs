#!/usr/bin/env node
/**
 * Central account link, product side (Central docs/LINKING.md, Supercharged issue #192).
 *
 * Central only lets a user into Supercharged once its operator has created a verified link for
 * (identity, organisation, application "desk"). The link needs proof, signed by Supercharged, that
 * the local user and company belong to that Central identity. This script makes both things the
 * operator needs, on the Supercharged server where the private key lives:
 *
 *   public-key   The entry for Central's TITAN_LINK_KEYS_FILE (public key only). Send it to the
 *                Central operator once, and again after a key rotation.
 *   link         A ready POST /v1/admin/provision body with a freshly signed assertion. It is valid
 *                for 300 seconds and can be used once.
 *
 * Usage (on the Supercharged server, with CENTRAL_LINK_SIGNING_KEY and CENTRAL_LINK_SIGNING_KID set):
 *   node --experimental-transform-types scripts/central-link-request.mjs public-key
 *   node --experimental-transform-types scripts/central-link-request.mjs link \
 *     --subject <Logto user id> --org <Logto organisation id> \
 *     --user <Supercharged user id> --company <Supercharged company id> \
 *     --identity <Central identity uuid> --organisation <Central organisation uuid>
 *
 * Prints JSON on stdout. Never prints the private key. Writes nothing.
 */
import { randomUUID } from 'node:crypto';
import {
  readLinkSigningConfig, linkPublicJwk, createLinkAssertionSigner, LINK_ASSERTION_MAX_TTL_SECONDS,
} from '../server/infrastructure/central-sso/link-assertion.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Central's opaque identifier rule for sub, org, lu and la (docs/LINKING.md). */
const OPAQUE = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/;

export function parseArgs(argv) {
  const [mode, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i];
    if (!key?.startsWith('--') || rest[i + 1] === undefined) throw new Error(`expected --name value pairs, got ${key ?? 'nothing'}`);
    flags[key.slice(2)] = rest[i + 1];
  }
  return { mode, flags };
}

export function publicKeyEntry(config, now = new Date()) {
  const { kid, x } = linkPublicJwk(config);
  return { productId: 'supercharged', keys: [{ kid, alg: 'EdDSA', jwk: { kty: 'OKP', crv: 'Ed25519', x }, notBefore: now.toISOString() }] };
}

export function linkRequest(config, flags, { now = () => Date.now(), uuid = randomUUID } = {}) {
  const need = ['subject', 'org', 'user', 'company', 'identity', 'organisation'];
  const missing = need.filter((k) => typeof flags[k] !== 'string' || flags[k] === '');
  if (missing.length) throw new Error(`missing --${missing.join(', --')}`);
  const unknown = Object.keys(flags).filter((k) => !need.includes(k));
  if (unknown.length) throw new Error(`unknown --${unknown.join(', --')}`);
  for (const k of ['subject', 'org', 'user', 'company']) {
    if (!OPAQUE.test(flags[k])) throw new Error(`--${k} must be an opaque id (8 to 128 letters, digits, . _ : -), never an email or a name`);
  }
  if (!UUID.test(flags.company)) throw new Error('--company must be the Supercharged company uuid');
  for (const k of ['identity', 'organisation']) if (!UUID.test(flags[k])) throw new Error(`--${k} must be Central's uuid for it`);
  const sign = createLinkAssertionSigner({ config, now, ttlSeconds: LINK_ASSERTION_MAX_TTL_SECONDS });
  const signed = sign({ sub: flags.subject, org: flags.org, lu: flags.user, la: flags.company.toLowerCase() });
  return {
    expiresAt: new Date(signed.exp * 1000).toISOString(),
    body: {
      requestId: uuid(),
      authorityReference: `supercharged-link:${flags.company.toLowerCase()}`,
      command: {
        kind: 'link',
        id: uuid(),
        identityId: flags.identity.toLowerCase(),
        organisationId: flags.organisation.toLowerCase(),
        applicationId: 'desk',
        localUserId: flags.user,
        localAccountId: flags.company.toLowerCase(),
        assertion: signed.token,
      },
    },
  };
}

async function main() {
  let parsed;
  try { parsed = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  const { mode, flags } = parsed;
  if (mode !== 'public-key' && mode !== 'link') {
    console.error('usage: central-link-request.mjs public-key | link --subject .. --org .. --user .. --company .. --identity .. --organisation ..');
    process.exit(2);
  }
  try {
    const config = readLinkSigningConfig(process.env);
    const out = mode === 'public-key' ? publicKeyEntry(config) : linkRequest(config, flags);
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  } catch (e) {
    console.error(e?.code ? `${e.code}: ${e.message}` : e?.message ?? String(e));
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
