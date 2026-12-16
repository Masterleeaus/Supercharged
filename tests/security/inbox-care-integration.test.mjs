import test from 'node:test';
import assert from 'node:assert/strict';
import { createInboxService } from '../../server/modules/inbox/inbox-service.ts';

const companyId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const threadId = 'thread-a';
function msg(body, extras = {}) {
  return { companyId, threadId, id: 'message-a', direction: 'inbound', authorKind: 'contact', status: 'received', body, ...extras };
}
function service(messages, thread = { companyId, id: threadId }) {
  return createInboxService({
    store: {
      async findThread(co, id) { return co === companyId && id === threadId ? thread : null; },
      async listMessages(co, id) { assert.equal(co, companyId); assert.equal(id, threadId); return messages; },
    },
    approvals: {},
    compliance: { async check() { throw Error('unexpected send'); }, async recordBlock() { throw Error('unexpected send'); } },
  });
}
test('authorized native inbox reads classify all reported incident routes, without mutating persisted message', async () => {
  const stored = msg('Unsafe equipment caused property damage and a privacy breach. Please refund the wrong charge.');
  const [result] = await service([stored]).listMessages(companyId, threadId);
  assert.equal(result.customerCare.source, 'reported');
  assert.deepEqual(result.customerCare.routes, ['safety', 'privacy', 'property-damage', 'payment', 'service']);
  assert.equal(result.customerCare.requiresHumanReview, true);
  assert.equal(stored.customerCare, undefined);
});
test('native inbox uses shared enquiry matcher; outbound messages are not customer reports', async () => {
  const messages = [msg('Please book.'), msg('I have a complaint.'), msg('Please send a quote.', { direction: 'outbound', authorKind: 'staff', status: 'draft' }), msg('Hello')];
  const results = await service(messages).listMessages(companyId, threadId);
  assert.equal(results[0].customerCare.intent, 'book');
  assert.equal(results[0].customerCare.requiresHumanReview, false);
  assert.deepEqual(results[1].customerCare.routes, ['service']);
  assert.equal(results[2].customerCare, undefined);
  assert.equal(results[3].customerCare, undefined);
});
test('foreign thread or message fails closed before reported care projection', async () => {
  await assert.rejects(service([msg('Please book.')]).listMessages('f47ac10b-58cc-4372-a567-0e02b2c3d478', threadId), /Thread not found/);
  await assert.rejects(service([msg('Please book.', { companyId: 'f47ac10b-58cc-4372-a567-0e02b2c3d478' })]).listMessages(companyId, threadId), /Message scope mismatch/);
  await assert.rejects(service([msg('Please book.', { threadId: 'thread-b' })]).listMessages(companyId, threadId), /Message scope mismatch/);
});
