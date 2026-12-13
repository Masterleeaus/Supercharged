/**
 * scripts/central-link-request.mjs: the key entry and provision body Central's operator needs to
 * create the Supercharged link (Central docs/LINKING.md). No network, no database.
 *
 *   node --test --experimental-transform-types tests/scripts/central-link-request.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createPublicKey } from 'node:crypto';
import { parseArgs, publicKeyEntry, linkRequest } from '../../scripts/central-link-request.mjs';
import { verifyLinkAssertion, createNonceLedger } from '../../server/infrastructure/central-sso/link-assertion.ts';

const { privateKey } = generateKeyPairSync('ed25519');
const config = { privateKey, kid: 'supercharged-2026-12' };
const good = {
  subject: 'usr_7f3k2m9a', org: 'org_4hq8c1zd', user: 'user-1842a',
  company: '11111111-1111-4111-8111-111111111111',
  identity: '22222222-2222-4222-8222-222222222222', organisation: '33333333-3333-4333-8333-333333333333',
};

test('public-key prints only the public key, in Central key-set form', () => {
  const entry = publicKeyEntry(config, new Date('2026-12-13T00:00:00Z'));
  assert.equal(entry.productId, 'supercharged');
  assert.deepEqual(Object.keys(entry.keys[0]).sort(), ['alg', 'jwk', 'kid', 'notBefore']);
  assert.deepEqual(Object.keys(entry.keys[0].jwk).sort(), ['crv', 'kty', 'x']);
  assert.equal(entry.keys[0].jwk.x, createPublicKey(privateKey).export({ format: 'jwk' }).x);
  assert.doesNotMatch(JSON.stringify(entry), /"d"/);
});

test('link builds a desk link command with a signed, single-use assertion', () => {
  const { body, expiresAt } = linkRequest(config, good);
  assert.deepEqual(Object.keys(body).sort(), ['authorityReference', 'command', 'requestId']);
  assert.equal(body.command.kind, 'link');
  assert.equal(body.command.applicationId, 'desk');
  assert.equal(body.command.localAccountId, good.company);
  assert.equal(body.command.localUserId, good.user);
  assert.ok(Date.parse(expiresAt) - Date.now() <= 300_000);
  const ledger = createNonceLedger();
  const { claims } = verifyLinkAssertion(body.command.assertion, { publicKey: createPublicKey(privateKey), kid: config.kid, ledger });
  assert.equal(claims.sub, good.subject);
  assert.equal(claims.org, good.org);
  assert.equal(claims.la, good.company);
  assert.equal(claims.aud, 'titan-central');
});

test('link refuses emails, missing values and unknown flags', () => {
  assert.throws(() => linkRequest(config, { ...good, user: 'someone@example.com' }), /opaque id/);
  assert.throws(() => linkRequest(config, { ...good, identity: 'not-a-uuid' }), /uuid/);
  const { org, ...noOrg } = good;
  assert.throws(() => linkRequest(config, noOrg), /missing --org/);
  assert.throws(() => linkRequest(config, { ...good, email: 'x' }), /unknown --email/);
});

test('arguments come in --name value pairs', () => {
  assert.deepEqual(parseArgs(['link', '--org', 'org_1']), { mode: 'link', flags: { org: 'org_1' } });
  assert.throws(() => parseArgs(['link', '--org']), /pairs/);
});
