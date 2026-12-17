// #471/#252: actual PostgreSQL role boundary, migration repeat and down.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createScratchDatabase, enabled, ensureRestrictedRole, readMigration } from './support/tenancy-migration-chain.mjs';

const name='0071_restrict_business_credentials';
const secrets=['otp_verifications','refresh_tokens','user_two_step','user_two_step_backup_codes','two_step_challenges','company_invitations'];
const company='11111111-1111-4111-8111-111111111111';
async function apply(client,sql) {
 await client.query('BEGIN');
 try { await client.query(sql); await client.query('COMMIT'); }
 catch(error) { await client.query('ROLLBACK'); throw error; }
}
async function denied(client,sql) {
 await client.query('BEGIN');
 try {
  await client.query('SET LOCAL ROLE desk_app');
  await client.query("SELECT set_config('app.company_id',$1,true)",[company]);
  await assert.rejects(client.query(sql),error=>error.code==='42501');
 } finally { await client.query('ROLLBACK'); }
}
test('business role cannot read or change legacy credentials; repeat and rollback preserve rows', {skip:!enabled}, async()=>{
 const scratch=await createScratchDatabase(),client=new pg.Client({connectionString:scratch.url});
 await client.connect();
 try {
  await ensureRestrictedRole(client);
  await client.query(`CREATE TABLE users(id varchar PRIMARY KEY,password text NOT NULL);
   CREATE TABLE otp_verifications(id varchar PRIMARY KEY,company_id uuid,otp_code text);
   CREATE TABLE refresh_tokens(id varchar PRIMARY KEY,company_id uuid,token text);
   CREATE TABLE company_invitations(id uuid PRIMARY KEY,token_hash text);
   INSERT INTO users VALUES('u1','fixture-hash');
   INSERT INTO otp_verifications VALUES('o1','${company}','fixture-code');
   INSERT INTO refresh_tokens VALUES('r1','${company}','fixture-refresh');`);
  await apply(client,readMigration('0031_tenant_rls_company_tables'));
  await apply(client,readMigration('0042_user_two_step'));
  await client.query('GRANT SELECT(secret_encrypted) ON user_two_step TO desk_app; GRANT SELECT(password) ON users TO PUBLIC');
  // Before the new boundary, company RLS really does expose its own credential rows.
  await client.query('BEGIN');
  try {
   await client.query('SET LOCAL ROLE desk_app');
   await client.query("SELECT set_config('app.company_id',$1,true)",[company]);
   assert.equal((await client.query('SELECT token FROM refresh_tokens')).rows[0].token,'fixture-refresh');
  } finally { await client.query('ROLLBACK'); }
  await apply(client,readMigration(name));
  const check=async()=>{
   for(const table of secrets) {
    await denied(client,'SELECT * FROM public.'+table);
    await denied(client,'DELETE FROM public.'+table);
   }
   await denied(client,'SELECT password FROM public.users');
   assert.equal((await client.query("SELECT password FROM users WHERE id='u1'")).rows[0].password,'fixture-hash');
   assert.equal((await client.query("SELECT token FROM refresh_tokens WHERE id='r1'")).rows[0].token,'fixture-refresh');
   assert.equal((await client.query("SELECT otp_code FROM otp_verifications WHERE id='o1'")).rows[0].otp_code,'fixture-code');
  };
  await check();
  // Repeat earlier grants, then forward migration as the safe runner does.
  await apply(client,readMigration('0031_tenant_rls_company_tables'));
  await apply(client,readMigration(name)); await apply(client,readMigration(name));
  await check();
  // A broader table-level grant cannot be hidden by revoking a column grant.
  await client.query('GRANT SELECT ON users TO desk_app');
  await assert.rejects(apply(client,readMigration(name)),/users.password privilege remains/);
  await client.query('REVOKE SELECT ON users FROM desk_app');
  await check();
  // Down files own their transaction; do not wrap them in another BEGIN/COMMIT.
  await client.query(readMigration(name,'down'));
  assert.equal((await client.query("SELECT has_table_privilege('desk_app','public.refresh_tokens','SELECT') AS ok")).rows[0].ok,true);
  await apply(client,readMigration(name)); await check();
 } finally { await client.end();await scratch.drop(); }
});
