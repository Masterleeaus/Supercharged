import test from 'node:test';
import assert from 'node:assert/strict';
import { checkConsent } from '../../server/modules/comms/consent.ts';

const now = '2026-11-15T10:00:00Z';
const stop = (channel, source, at) => ({ channel, action: 'opt_out', source, at });
const start = at => ({ channel: 'sms', action: 'opt_in', source: 'contact', at });
const decide = consents => checkConsent({ channel: 'sms', now, contact: { handles: { phone: '+61400000001' }, consents } });
const denied = { allowed: false, reason: 'opted_out' };
const ownStop = stop('sms', 'contact', '2026-03-01T00:00:00Z');
const ownStart = start('2026-04-01T00:00:00Z');

for (const [channel, source] of [['all', 'contact'], ['sms', 'staff'], ['sms', 'import'], ['sms', 'system']]) {
  test(`permanent ${channel}/${source} opt-out survives a later contact STOP and START`, () => {
    const permanent = stop(channel, source, '2026-02-01T00:00:00Z');
    assert.deepEqual(decide([permanent, ownStop, ownStart]), denied);
    assert.deepEqual(decide([ownStart, ownStop, permanent]), denied);
  });
}
test('same-timestamp permanent restriction cannot be hidden by record ordering', () => {
  const permanent = stop('all', 'staff', ownStop.at);
  assert.deepEqual(decide([ownStop, permanent, ownStart]), denied);
  assert.deepEqual(decide([permanent, ownStop, ownStart]), denied);
});
test('a contact can still reinstate their own SMS STOP with a later START', () => {
  assert.deepEqual(decide([ownStop, ownStart]), { allowed: true });
  assert.deepEqual(decide([ownStart, ownStop]), { allowed: true });
});
test('same-time or older START and non-contact opt-ins cannot reinstate STOP', () => {
  assert.deepEqual(decide([ownStop, start(ownStop.at)]), denied);
  assert.deepEqual(decide([ownStop, start('2026-02-01T00:00:00Z')]), denied);
  assert.deepEqual(decide([ownStop, { ...ownStart, source: 'staff' }]), denied);
});
test('a permanent restriction on a different channel does not block SMS', () => {
  assert.deepEqual(decide([stop('email', 'staff', ownStop.at), ownStop, ownStart]), { allowed: true });
});
