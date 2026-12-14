// Licence: original TitanZero test code. No Mastra or VoltAgent source is copied.
// Issue #471 phase 3, PR #635: accepting an invitation and changing a company role are each one transaction.
// These tests drive the store with a fake client that records statements and can fail one of them.
// The same functions run against real PostgreSQL in tests/postgres/tenant-postgres-company-invitations.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptInvitationAtomically,
  setCompanyRoleAudited,
  CLAIM_INVITATION_SQL,
  ADD_MEMBERSHIP_SQL,
  LOCK_MEMBERSHIP_SQL,
  UPDATE_ROLE_SQL,
  RECORD_ROLE_CHANGE_SQL,
} from '../../server/routes/company-membership-store.ts';

const COMPANY = '11111111-1111-4111-8111-111111111111';

function fakeClient(answers = {}, failOn = null) {
  const calls = [];
  return {
    calls,
    async query(text, params) {
      calls.push(text);
      if (failOn && text === failOn) throw new Error('simulated failure');
      return { rows: answers[text] ?? [] };
    },
  };
}

test('accept: claim and membership insert commit together', async () => {
  const client = fakeClient({ [CLAIM_INVITATION_SQL]: [{ companyId: COMPANY, role: 'member' }] });
  const result = await acceptInvitationAtomically(client, { invitationId: 'inv-1', userId: 'u1' });
  assert.deepEqual(result, { status: 'joined', companyId: COMPANY, role: 'member' });
  assert.deepEqual(client.calls, ['BEGIN', CLAIM_INVITATION_SQL, ADD_MEMBERSHIP_SQL, 'COMMIT']);
});

test('accept: a failed membership insert rolls back the claim and reports the error', async () => {
  const client = fakeClient({ [CLAIM_INVITATION_SQL]: [{ companyId: COMPANY, role: 'admin' }] }, ADD_MEMBERSHIP_SQL);
  await assert.rejects(acceptInvitationAtomically(client, { invitationId: 'inv-1', userId: 'u1' }), /simulated failure/);
  assert.deepEqual(client.calls, ['BEGIN', CLAIM_INVITATION_SQL, ADD_MEMBERSHIP_SQL, 'ROLLBACK']);
  assert.ok(!client.calls.includes('COMMIT'));
});

test('accept: an invitation that is used, cancelled or expired is not claimed and nothing is inserted', async () => {
  const client = fakeClient();
  assert.deepEqual(await acceptInvitationAtomically(client, { invitationId: 'inv-1', userId: 'u1' }), { status: 'used' });
  assert.deepEqual(client.calls, ['BEGIN', CLAIM_INVITATION_SQL, 'ROLLBACK']);
  assert.match(CLAIM_INVITATION_SQL, /accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now\(\)/);
});

test('role change: membership is locked, changed and recorded with old and new role in one transaction', async () => {
  const client = fakeClient({ [LOCK_MEMBERSHIP_SQL]: [{ role: 'member' }], [RECORD_ROLE_CHANGE_SQL]: [{ id: '7' }] });
  const result = await setCompanyRoleAudited(client, { actorUserId: 'admin-1', companyId: COMPANY, targetUserId: 'u1', newRole: 'owner' });
  assert.deepEqual(result, { status: 'changed', oldRole: 'member', newRole: 'owner', recordId: '7' });
  assert.deepEqual(client.calls, ['BEGIN', LOCK_MEMBERSHIP_SQL, UPDATE_ROLE_SQL, RECORD_ROLE_CHANGE_SQL, 'COMMIT']);
  assert.match(LOCK_MEMBERSHIP_SQL, /FOR UPDATE/);
  assert.match(RECORD_ROLE_CHANGE_SQL, /\(company_id, target_user_id, actor_user_id, old_role, new_role\)/);
});

test('role change: if the record cannot be written, the role change rolls back', async () => {
  const client = fakeClient({ [LOCK_MEMBERSHIP_SQL]: [{ role: 'member' }] }, RECORD_ROLE_CHANGE_SQL);
  await assert.rejects(
    setCompanyRoleAudited(client, { actorUserId: 'admin-1', companyId: COMPANY, targetUserId: 'u1', newRole: 'owner' }),
    /simulated failure/,
  );
  assert.deepEqual(client.calls, ['BEGIN', LOCK_MEMBERSHIP_SQL, UPDATE_ROLE_SQL, RECORD_ROLE_CHANGE_SQL, 'ROLLBACK']);
});

test('role change: a user who is not a member is refused and nothing is written', async () => {
  const client = fakeClient();
  const result = await setCompanyRoleAudited(client, { actorUserId: 'admin-1', companyId: COMPANY, targetUserId: 'u9', newRole: 'admin' });
  assert.deepEqual(result, { status: 'not_member' });
  assert.deepEqual(client.calls, ['BEGIN', LOCK_MEMBERSHIP_SQL, 'ROLLBACK']);
});
