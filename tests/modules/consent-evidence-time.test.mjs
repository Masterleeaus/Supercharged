import test from 'node:test';
import assert from 'node:assert/strict';
import { checkConsent } from '../../server/modules/comms/consent.ts';

const now = '2026-12-16T01:00:00Z';
const grant = { channel: 'sms', action: 'opt_in', at: now, source: 'contact' };
const stop = { ...grant, action: 'opt_out', at: '2026-12-15T00:00:00Z' };
const decide = (consents, clock = now) => checkConsent({ channel: 'sms', contact: { handles: { phone: '+61400000001' }, consents }, now: clock });
const invalid = { allowed: false, reason: 'invalid_contact' };

test('future opt-in is not evidence of present consent', () => {
  assert.deepEqual(decide([{ ...grant, at: '2026-12-16T01:00:01Z' }]), invalid);
});
test('future START cannot reinstate a prior STOP', () => {
  assert.deepEqual(decide([stop, { ...grant, at: '2026-12-16T01:00:01Z' }]), invalid);
});
test('future opt-out cannot be ignored to authorise a send', () => {
  assert.equal(decide([grant, { ...stop, at: '2026-12-16T01:00:01Z' }]).allowed, false);
});
test('invalid decision clock blocks even with no quiet hours', () => {
  for (const clock of [NaN, 'not a date', new Date(NaN), null]) assert.deepEqual(decide([grant], clock), invalid);
});
test('unknown consent source cannot grant permission', () => {
  assert.deepEqual(decide([{ ...grant, source: 'unknown' }]), invalid);
});
test('malformed withdrawal action cannot be ignored', () => {
  assert.deepEqual(decide([grant, { ...stop, action: 'opt-out' }]), invalid);
});
test('valid contemporaneous or historical evidence remains eligible', () => {
  for (const at of [now, '2026-12-15T00:00:00Z', Date.parse(now), new Date(now)]) assert.deepEqual(decide([{ ...grant, at }]), { allowed: true });
  assert.deepEqual(decide([stop, grant]), { allowed: true });
});

test('legacy form evidence is readable, but cannot lift a contact STOP', () => {
  assert.deepEqual(decide([{ ...grant, source: 'form' }]), { allowed: true });
  assert.deepEqual(decide([stop, { ...grant, source: 'form' }]), { allowed: false, reason: 'opted_out' });
});
