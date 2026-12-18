import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_OWNER_ONLY_ABOVE_CENTS,
  MAX_OWNER_ONLY_ABOVE_CENTS,
  approvalAuthority,
  approverRequirement,
  classifyTeamAction,
  decideTeamAction,
  parseOwnerOnlyAboveCents,
  teamAmountCents,
  teamDeclaredAmountCents,
  teamMoneyRecordIds,
} from '../../server/workforce/capabilities/team-permissions.ts';
import { MVP_TEAM_DUTIES, MVP_TOOL_SOURCES } from '../../server/workforce/capabilities/mvp-teams.ts';

const call = (team, toolId, access, params = {}) => ({ team, toolId, access, params });

test('the default owner-only amount is $1,000', () => {
  assert.equal(DEFAULT_OWNER_ONLY_ABOVE_CENTS, 100_000);
});

test('reads never ask, for any team, even on invoices and payments', () => {
  assert.deepEqual(decideTeamAction(call('finance-admin', 'invoices.list', 'read')), { mode: 'run_alone', reason: 'read' });
  assert.deepEqual(decideTeamAction(call('sales', 'payments.list', 'read', { invoiceId: 'x' })), { mode: 'run_alone', reason: 'read' });
});

test('routine changes run alone: staff tasks, booking messages and quote follow-ups', () => {
  assert.equal(decideTeamAction(call('operations', 'staff_tasks.create', 'write', { title: 'Call back' })).mode, 'run_alone');
  assert.equal(decideTeamAction(call('operations', 'customer_messages.draft', 'write', { bookingId: 'b1' })).mode, 'run_alone');
  assert.equal(decideTeamAction(call('sales', 'customer_messages.draft', 'write', { estimateId: 'q1' })).mode, 'run_alone');
});

test('money asks: every Finance Administration change, money tools, and calls naming an invoice, payment or amount', () => {
  assert.deepEqual(decideTeamAction(call('finance-admin', 'staff_tasks.create', 'write')), {
    mode: 'needs_approval', reason: 'finance_team', amountCents: null, approver: 'owner',
  });
  assert.equal(decideTeamAction(call('operations', 'refund_requests.prepare', 'write')).reason, 'money_tool');
  assert.equal(decideTeamAction(call('sales', 'invoices.create', 'write')).reason, 'money_tool');
  assert.equal(decideTeamAction(call('sales', 'customer_messages.draft', 'write', { invoiceId: 'i1' })).reason, 'money_record');
  assert.equal(decideTeamAction(call('operations', 'staff_tasks.create', 'write', { amount_cents: 500 })).reason, 'money_record');
});

test('an unknown or missing access counts as a change, so it cannot dodge the money rule', () => {
  assert.equal(decideTeamAction(call('finance-admin', 'invoices.list', undefined)).mode, 'needs_approval');
  assert.equal(decideTeamAction(call('finance-admin', 'invoices.list', 'READ')).mode, 'needs_approval');
});

test('admins approve at or below the company amount; above it, or with no amount, only the owner', () => {
  const at = decideTeamAction(call('finance-admin', 'customer_messages.draft', 'write', { amountCents: 100_000 }));
  assert.equal(at.approver, 'owner_or_admin');
  assert.equal(at.amountCents, 100_000);
  assert.equal(decideTeamAction(call('finance-admin', 'customer_messages.draft', 'write', { amountCents: 100_001 })).approver, 'owner');
  assert.equal(decideTeamAction(call('finance-admin', 'customer_messages.draft', 'write', { invoiceId: 'i' })).approver, 'owner');
  // A company that sets $250 sends a $300 request to the owner.
  assert.equal(decideTeamAction(call('finance-admin', 'customer_messages.draft', 'write', { amountCents: 30_000 }), 25_000).approver, 'owner');
  assert.equal(approverRequirement(0, 0), 'owner_or_admin');
  assert.equal(approverRequirement(1, 0), 'owner');
});

test('a call that names an invoice or payment is owner-only here: the stored amount governs, not the stated one', () => {
  for (const params of [
    { invoiceId: 'i', amountCents: 100 },
    { invoice_id: 'i', amountCents: 0 },
    { paymentId: 'p', amount_cents: 1 },
    { payment_id: 'p' },
  ]) {
    const decision = decideTeamAction(call('finance-admin', 'customer_messages.draft', 'write', params));
    assert.equal(decision.amountCents, null);
    assert.equal(decision.approver, 'owner');
    assert.equal(teamAmountCents(params), null);
  }
  assert.equal(teamDeclaredAmountCents({ invoiceId: 'i', amountCents: 100 }), 100);
  assert.equal(teamDeclaredAmountCents({}), undefined);
  assert.equal(teamDeclaredAmountCents({ amountCents: 1, amount_cents: 2 }), null);
  assert.deepEqual(teamMoneyRecordIds({ invoiceId: 'i', invoice_id: 'i' }), { invoiceId: 'i', paymentId: null });
  assert.equal(teamMoneyRecordIds({ invoiceId: 'i', invoice_id: 'j' }), null);
  assert.equal(teamMoneyRecordIds({ paymentId: 7 }), null);
  assert.equal(teamMoneyRecordIds({ invoiceId: '' }), null);
});

test('a malformed amount is treated as unknown, so only the owner may approve', () => {
  for (const amountCents of [-1, 1.5, '500', Number.NaN, Number.MAX_SAFE_INTEGER + 2, null]) {
    const decision = decideTeamAction(call('finance-admin', 'customer_messages.draft', 'write', { amountCents }));
    assert.equal(decision.amountCents, null);
    assert.equal(decision.approver, 'owner');
  }
});

test('only own data properties count, so a getter or an inherited key is ignored', () => {
  let read = false;
  const params = Object.create({ invoiceId: 'inherited' });
  Object.defineProperty(params, 'amountCents', { enumerable: true, get() { read = true; return 1; } });
  assert.equal(classifyTeamAction(call('sales', 'staff_tasks.create', 'write', params)).kind, 'routine');
  assert.equal(read, false);
});

test('approval authority: owner always, admin within the amount, members and others never', () => {
  assert.equal(approvalAuthority('owner', 'owner'), 'allowed');
  assert.equal(approvalAuthority('owner', 'owner_or_admin'), 'allowed');
  assert.equal(approvalAuthority('admin', 'owner_or_admin'), 'allowed');
  assert.equal(approvalAuthority('admin', 'owner'), 'owner_required');
  for (const role of ['member', 'manager', 'agent', '', null, undefined, 'OWNER']) {
    assert.equal(approvalAuthority(role, 'owner_or_admin'), 'forbidden');
  }
});

test('the owner-only amount accepts whole cents from 0 to $1 billion only', () => {
  assert.equal(parseOwnerOnlyAboveCents(0), 0);
  assert.equal(parseOwnerOnlyAboveCents('250000'), 250_000);
  assert.equal(parseOwnerOnlyAboveCents(MAX_OWNER_ONLY_ABOVE_CENTS), MAX_OWNER_ONLY_ABOVE_CENTS);
  for (const bad of [-1, 1.5, MAX_OWNER_ONLY_ABOVE_CENTS + 1, '1e5', '', null, undefined, Number.NaN]) {
    assert.throws(() => parseOwnerOnlyAboveCents(bad), /Invalid owner-only approval amount/);
  }
});

test('MVP duties: Sales and Operations run alone; Finance Administration asks before its staff tasks and drafts', () => {
  const access = (tool) => (MVP_TOOL_SOURCES[tool].kind === 'read' ? 'read' : 'write');
  const asking = [];
  for (const duty of MVP_TEAM_DUTIES) {
    for (const tool of duty.tools) {
      const decision = decideTeamAction(call(duty.team, tool, access(tool)));
      if (decision.mode === 'needs_approval') asking.push(`${duty.team}:${duty.dutyId}:${tool}`);
    }
  }
  assert.deepEqual(asking.sort(), [
    'finance-admin:overdue-reminders:customer_messages.draft',
    'finance-admin:weekly-reconciliation:staff_tasks.create',
  ]);
});

test('transfer-shaped team writes always require owner even below the company threshold', () => {
 for (const tool of ['refunds.issue','payouts.send','transfers.create','payroll.release','supplier_payments.send','payments.send']) {
  const d=decideTeamAction(call('operations',tool,'write',{amountCents:1}),MAX_OWNER_ONLY_ABOVE_CENTS);
  assert.equal(d.mode,'needs_approval',tool);
  assert.equal(d.approver,'owner',tool);
 }
 // Preparation and inbound accounting retain existing supervision/threshold rules.
 for(const tool of ['refund_requests.prepare','payments.record','invoices.mark_sent']) {
  assert.equal(decideTeamAction(call('finance-admin',tool,'write',{amountCents:1})).approver,'owner_or_admin',tool);
 }
});
