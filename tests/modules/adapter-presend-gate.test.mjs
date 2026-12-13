// Issues #551 (WhatsApp), #552 (Messenger, Instagram, Telegram) and #553 (email): every provider adapter runs
// the shared pre-send gate as the last step before the audit and the provider call.
// For each adapter: an allowed send reaches the provider once; each block reason is refused, recorded and
// never reaches the provider; a gate that throws, or a block that cannot be recorded, fails closed.
// Provider clients are stubs: no network. One test per adapter also uses the real createPreSendGate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWhatsAppProviderAdapter } from '../../server/modules/comms/whatsapp-provider-adapter.ts';
import { sendMessengerReply } from '../../server/modules/comms/messenger-provider-adapter.ts';
import {
  createTelegramProviderAdapter,
  TelegramAdapterRefusedError,
} from '../../server/modules/comms/telegram-provider-adapter.ts';
import { createEmailProviderAdapter } from '../../server/modules/comms/email-provider-adapter.ts';
import { createPreSendGate } from '../../server/modules/comms/presend-gate.ts';
import { runAdapterPreSendGate } from '../../server/modules/comms/adapter-presend-gate.ts';
import { createSuppressionList } from '../../server/modules/comms/suppression.ts';

const COMPANY = '11111111-2222-4333-8444-555555555555';
const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 10, 3, 12, 0, 0);
const OPT_IN_AT = '2026-01-01T00:00:00Z';

const BLOCK_REASONS = ['suppressed', 'no_consent', 'channel_not_consented', 'opted_out', 'quiet_hours', 'invalid_contact'];

/** A scripted gate: returns the given decision and keeps every check and every recorded block. */
function scriptedGate({ decision = { allowed: true }, checkThrows = false, recordThrows = false } = {}) {
  const checks = [];
  const blocks = [];
  return {
    checks,
    blocks,
    gate: {
      async check(input) {
        checks.push(input);
        if (checkThrows) throw new Error('gate down');
        return decision;
      },
      async recordBlock(input, reason) {
        if (recordThrows) throw new Error('store down');
        blocks.push({ ...input, reason });
      },
    },
  };
}

function realGate(contact) {
  const blocks = [];
  const gate = createPreSendGate({
    suppression: createSuppressionList(),
    async loadContact() { return contact; },
    async loadQuietHours() { return null; },
    now: () => new Date(NOW),
    async recordBlocked(record) { blocks.push(record); },
  });
  return { gate, blocks };
}

const consents = (channel, extra = []) => [{ channel, action: 'opt_in', at: OPT_IN_AT, source: 'contact' }, ...extra];
const optOut = (channel) => [{ channel, action: 'opt_out', at: '2026-02-01T00:00:00Z', source: 'contact' }];

// Each harness sends one message through its adapter with the given gate. It returns the refusal reason
// (or null when sent) and how many provider calls were made.
const HARNESSES = {
  whatsapp: {
    channel: 'whatsapp',
    address: '61412345678',
    contact: (extra) => ({ handles: { phone: '61412345678' }, consents: consents('whatsapp', extra), timezone: 'UTC' }),
    async send(gate, contact = this.contact()) {
      const calls = [];
      const adapter = createWhatsAppProviderAdapter({
        phoneNumberId: '109876543210987',
        accessToken: 'EAAG-secret-token-value-123',
        company: 'Clean Smart',
        companyId: COMPANY,
        http: async (url, init) => {
          calls.push({ url, init });
          return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.1' }] }) };
        },
        gate,
      });
      const result = await adapter.send({
        to: this.address, contact, now: NOW, lastInboundAt: NOW - HOUR, text: 'Hi', actorId: 'staff-1',
      });
      return { reason: result.ok ? null : result.reason, calls: calls.length };
    },
  },
  messenger: {
    channel: 'messenger',
    address: '1234567890',
    contact: (extra) => ({ handles: { messenger: '1234567890' }, consents: consents('messenger', extra), timezone: 'UTC' }),
    async send(gate, contact = this.contact(), channel = 'messenger') {
      const calls = [];
      const result = await sendMessengerReply({
        channel,
        accessToken: 'meta-secret-token',
        recipientId: this.address,
        text: 'Hello',
        contact,
        lastInboundAt: NOW - HOUR,
        now: NOW,
        http: { async post(url, body) { calls.push({ url, body }); return { message_id: 'm_1' }; } },
        companyId: COMPANY,
        actorId: 'staff-1',
        gate,
      });
      return { reason: result.ok ? null : result.reason, calls: calls.length };
    },
  },
  telegram: {
    channel: 'telegram',
    address: '98765',
    contact: (extra) => ({ handles: { telegram: '98765' }, consents: consents('telegram', extra), timezone: 'UTC' }),
    async send(gate, contact = this.contact()) {
      const calls = [];
      const adapter = createTelegramProviderAdapter({
        token: '123456:telegram-secret',
        http: { async post(url, body) { calls.push({ url, body }); return { ok: true, result: { message_id: 42 } }; } },
        gate,
      });
      try {
        const result = await adapter.send({
          companyId: COMPANY, contact, chatId: 98765, text: 'Hello', now: NOW, actorId: 'staff-1',
        });
        return { reason: result.ok ? null : result.reason, calls: calls.length };
      } catch (error) {
        assert.ok(error instanceof TelegramAdapterRefusedError, 'a refusal is a typed error');
        return { reason: error.reason, calls: calls.length };
      }
    },
  },
  email: {
    channel: 'email',
    address: 'jane.doe@example.com',
    contact: (extra) => ({ handles: { email: 'jane.doe@example.com' }, consents: consents('email', extra), timezone: 'UTC' }),
    async send(gate, contact = this.contact()) {
      const calls = [];
      const adapter = createEmailProviderAdapter({
        companyId: COMPANY,
        suppression: createSuppressionList(),
        loadContact: async () => contact,
        buildUnsubscribeUrl: () => 'https://app.example.com/unsubscribe/t',
        base: async (message) => { calls.push(message); return { success: true, messageId: 'provider-1' }; },
        now: () => new Date(NOW),
        actorId: 'staff-1',
        gate,
      });
      const result = await adapter({ to: this.address, subject: 'Hi', text: 'Hello' });
      const reason = result.success ? null : result.error.replace(/^gate_(?!error$)/, '');
      return { reason, calls: calls.length };
    },
  },
};

for (const [name, h] of Object.entries(HARNESSES)) {
  test(`${name}: a send the gate allows reaches the provider once and is checked once`, async () => {
    const s = scriptedGate();
    const out = await h.send(s.gate);
    assert.deepEqual(out, { reason: null, calls: 1 });
    assert.equal(s.checks.length, 1);
    assert.equal(s.checks[0].companyId, COMPANY);
    assert.equal(s.checks[0].channel, h.channel);
    assert.equal(s.checks[0].surface, 'inbox');
    assert.equal(s.checks[0].actorId, 'staff-1');
    assert.deepEqual(s.blocks, []);
  });

  for (const reason of BLOCK_REASONS) {
    test(`${name}: a gate block for ${reason} is refused, recorded and never reaches the provider`, async () => {
      const s = scriptedGate({ decision: { allowed: false, reason } });
      const out = await h.send(s.gate);
      assert.equal(out.calls, 0, 'no provider call');
      assert.notEqual(out.reason, null);
      assert.equal(s.blocks.length, 1);
      assert.equal(s.blocks[0].reason, reason);
      assert.equal(s.blocks[0].channel, h.channel);
    });
  }

  test(`${name}: a gate that throws fails closed with gate_error and no provider call`, async () => {
    const s = scriptedGate({ checkThrows: true });
    assert.deepEqual(await h.send(s.gate), { reason: 'gate_error', calls: 0 });
  });

  test(`${name}: a block that cannot be recorded fails closed with gate_error`, async () => {
    const s = scriptedGate({ decision: { allowed: false, reason: 'suppressed' }, recordThrows: true });
    assert.deepEqual(await h.send(s.gate), { reason: 'gate_error', calls: 0 });
  });

  test(`${name}: with the real gate, an opt-out the adapter has not seen still stops the send`, async () => {
    // The adapter is given a contact that is still opted in; the gate's contact opted out since.
    const { gate, blocks } = realGate(h.contact(optOut(h.channel)));
    const out = await h.send(gate, h.contact());
    assert.deepEqual(out, { reason: 'opted_out', calls: 0 });
    assert.equal(blocks.length, 1);
    assert.equal(blocks[0].reason, 'opted_out');
  });
}

test('instagram: the Messenger adapter sends Instagram through the same gate', async () => {
  const s = scriptedGate({ decision: { allowed: false, reason: 'no_consent' } });
  const contact = { handles: { instagram: '1234567890' }, consents: consents('instagram'), timezone: 'UTC' };
  const out = await HARNESSES.messenger.send(s.gate, contact, 'instagram');
  assert.deepEqual(out, { reason: 'no_consent', calls: 0 });
  assert.equal(s.checks[0].channel, 'instagram');
  assert.equal(s.blocks[0].channel, 'instagram');

  const allowed = scriptedGate();
  assert.deepEqual(await HARNESSES.messenger.send(allowed.gate, contact, 'instagram'), { reason: null, calls: 1 });
});

test('the gate helper passes when no gate is wired and treats an unreadable decision as gate_error', async () => {
  assert.deepEqual(await runAdapterPreSendGate({}, { companyId: COMPANY, channel: 'sms', address: '+61400000000' }), { ok: true });
  const s = scriptedGate({ decision: null });
  assert.deepEqual(
    await runAdapterPreSendGate({ gate: s.gate }, { companyId: COMPANY, channel: 'sms', address: '+61400000000' }),
    { ok: false, reason: 'gate_error' },
  );
  assert.equal(s.checks[0].actorId, 'system');
  assert.equal(s.blocks[0].reason, 'gate_error');
});

test('a gated WhatsApp or Messenger send without a company id is refused before the gate', async () => {
  const s = scriptedGate();
  const calls = [];
  const adapter = createWhatsAppProviderAdapter({
    phoneNumberId: '109876543210987', accessToken: 't', company: 'C',
    http: async () => { calls.push(1); return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'x' }] }) }; },
    gate: s.gate,
  });
  const result = await adapter.send({
    to: '61412345678', contact: HARNESSES.whatsapp.contact(), now: NOW, lastInboundAt: NOW - HOUR, text: 'Hi',
  });
  assert.deepEqual(result, { ok: false, reason: 'invalid_company' });
  assert.equal(calls.length, 0);
  assert.equal(s.checks.length, 0);
});

// Booking reminders (chatbot) use the same gate when one is wired. Production wiring is left to the owner,
// because the production gate has no consent store yet and would refuse every reminder as no_consent.
import {
  createEmailReminderSender,
  createWhatsappReminderSender,
} from '../../server/modules/chatbot/booking-providers/reminder-senders.ts';

const reminder = (channel, recipient) => ({
  companyId: COMPANY, appointmentId: 'appt-1', channel, recipient, body: 'See you at 9', idempotencyKey: 'k1',
});

test('reminders: a gated email reminder is refused without a retry and nothing is sent', async () => {
  const sent = [];
  const s = scriptedGate({ decision: { allowed: false, reason: 'opted_out' } });
  const sender = createEmailReminderSender(async (m) => { sent.push(m); return { success: true, messageId: 'x' }; }, { gate: s.gate });
  const result = await sender.send(reminder('email', 'jane.doe@example.com'));
  assert.deepEqual(result, { status: 'failed', retryable: false, reason: 'gate_opted_out' });
  assert.equal(sent.length, 0);
  assert.equal(s.blocks[0].channel, 'email');
  assert.equal(s.checks[0].actorId, 'system');
});

test('reminders: an allowed email reminder is sent once; a gate error fails closed and may retry', async () => {
  const sent = [];
  const send = async (m) => { sent.push(m); return { success: true, messageId: 'x' }; };
  const ok = await createEmailReminderSender(send, { gate: scriptedGate().gate }).send(reminder('email', 'jane.doe@example.com'));
  assert.equal(ok.status, 'sent');
  assert.equal(sent.length, 1);
  const err = await createEmailReminderSender(send, { gate: scriptedGate({ checkThrows: true }).gate })
    .send(reminder('email', 'jane.doe@example.com'));
  assert.deepEqual(err, { status: 'failed', retryable: true, reason: 'gate_error' });
  assert.equal(sent.length, 1);
});

test('reminders: a gated WhatsApp reminder is refused before any account or credential is read', async () => {
  let looked = 0;
  const s = scriptedGate({ decision: { allowed: false, reason: 'quiet_hours' } });
  const sender = createWhatsappReminderSender({
    resolveAccountId: () => { looked += 1; return 'acct-1'; },
    credentials: { load: async () => { looked += 1; return null; } },
    gate: s.gate,
  });
  const result = await sender.send(reminder('whatsapp', '+61412345678'), async () => { throw new Error('no network'); });
  assert.deepEqual(result, { status: 'failed', retryable: false, reason: 'gate_quiet_hours' });
  assert.equal(looked, 0);
  assert.equal(s.blocks[0].channel, 'whatsapp');
});
