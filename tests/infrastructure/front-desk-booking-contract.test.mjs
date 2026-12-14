import test from 'node:test';
import assert from 'node:assert/strict';
import { sign, SIGNATURE_WINDOW_S } from '../../server/infrastructure/front-desk/contract.ts';
import { BOOKING_CONTRACT, BOOKING_AUDIENCE, decodeSignedBookingCreate } from '../../server/infrastructure/front-desk/booking-contract.ts';

const now = 1800000000;
const binding = {site: 'site-one', secret: 'a'.repeat(64)};
const booking = {
 calendar_id: '00000000-0000-4000-8000-000000000001',
 service_id: '00000000-0000-4000-8000-000000000002',
 customer_name: 'Test customer', customer_email: 'customer@example.test',
 starts_at: '2027-02-01T10:00:00Z', ends_at: '2027-02-01T10:30:00Z',
};
const request = {contract: BOOKING_CONTRACT, audience: BOOKING_AUDIENCE, site: binding.site, idempotency_key: 'retry-key-1', booking};
function signed(value = request, {timestamp = now, nonce = 'b'.repeat(32), secret = binding.secret, site = binding.site, contract = BOOKING_CONTRACT} = {}) {
 const raw = Buffer.from(JSON.stringify(value));
 return {raw, headers: {'X-TZFD-Site': site, 'X-TZFD-Contract': contract,
  'X-TZFD-Timestamp': String(timestamp), 'X-TZFD-Nonce': nonce,
  'X-TZFD-Signature': sign(secret, String(timestamp), nonce, raw.toString('utf8'))}};
}
function decode(q, clock = now) { return decodeSignedBookingCreate(q.raw, q.headers, binding, clock); }

test('signed create binds site and separates durable retry key from transport nonce', () => {
 const q = signed();
 const result = decode(q);
 assert.equal(result.ok, true);
 assert.deepEqual(result.booking, booking);
 assert.equal(result.site, binding.site);
 assert.equal(result.idempotencyKey, request.idempotency_key);
 const retry = decode(signed(request, {nonce: 'c'.repeat(32)}));
 assert.equal(retry.ok, true);
 assert.notEqual(retry.nonce, result.nonce);
 assert.equal(retry.idempotencyKey, result.idempotencyKey);
 assert.equal(result.nonceExpiresAt.getTime(), (now + 2 * SIGNATURE_WINDOW_S + 60) * 1000);
});

test('rejects wrong site, contract, secret, stale clock and tampered body', () => {
 for (const q of [signed(request, {site: 'other'}), signed(request, {contract: 'tzfd-ai/1'}),
  signed(request, {secret: 'd'.repeat(64)}), signed(request, {timestamp: now - 301}),
  signed(request, {nonce: 'invalid'})]) assert.equal(decode(q).ok, false);
 const q = signed();
 q.raw = Buffer.concat([q.raw, Buffer.from(' ')]);
 assert.equal(decode(q).ok, false);
 assert.equal(decode(signed(), NaN).ok, false);
 assert.equal(decode(signed(), Infinity).ok, false);
});

test('rejects validly signed cross-audience and caller-controlled authority fields', () => {
 for (const value of [{...request, audience: 'supercharged.ai'},
  {...request, site: 'other'}, {...request, company_id: 'other'}, {...request, idempotency_key: 'short'},
  {...request, booking: {...booking, company_id: 'other'}},
  {...request, booking: {...booking, actor: 'user:admin'}},
  {...request, booking: {...booking, price_cents: 1}},
  {...request, booking: {...booking, metadata: {}}},
  {...request, booking: {...booking, service_id: ''}},
  {...request, booking: {...booking, customer_email: ''}}]) {
  assert.deepEqual(decode(signed(value)), {ok: false, status: 400, error: 'bad_request'});
 }
});

test('rejects oversized and invalid UTF-8 bodies before signature verification', () => {
 const q = signed();
 assert.equal(decode({...q, raw: Buffer.alloc(20000)}).ok, false);
 assert.equal(decode({...q, raw: Buffer.from([0xff])}).ok, false);
});
