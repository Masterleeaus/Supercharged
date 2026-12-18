// Issue 710 on real PostgreSQL. Owner decision, 16 December 2026: AI for paid-plan businesses only.
// A business has a paid plan when an active owner holds an active, unexpired subscription on an active, priced plan
// that is not named free. Subscriptions must explicitly belong to the requested company.
import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { createPaidPlanEntitlement } from '../../server/workforce/runtime/paid-plan-entitlement.ts';
import { createScratchDatabase, enabled } from './support/tenancy-migration-chain.mjs';

const NOW = new Date('2026-12-16T05:00:00Z');
const LATER = new Date('2027-01-16T05:00:00Z');
const EARLIER = new Date('2026-12-01T05:00:00Z');
const co = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;

test('paid plan only: owner, active, unexpired, priced and not free', { skip: enabled ? false : 'requires disposable PostgreSQL' }, async () => {
  const scratch = await createScratchDatabase();
  const db = new pg.Client({ connectionString: scratch.url });
  await db.connect();
  try {
    // The columns the check reads, with the types the app schema gives them.
    await db.query(`
      CREATE TABLE users(id varchar PRIMARY KEY, is_active boolean NOT NULL DEFAULT true, is_deleted boolean NOT NULL DEFAULT false);
      CREATE TABLE user_company_memberships(user_id varchar NOT NULL REFERENCES users(id), company_id uuid NOT NULL, role varchar(16) NOT NULL DEFAULT 'member', PRIMARY KEY(user_id, company_id));
      CREATE TABLE plans(id varchar PRIMARY KEY, name text NOT NULL UNIQUE, monthly_price numeric(10,2) NOT NULL, yearly_price numeric(10,2), is_active boolean NOT NULL DEFAULT true);
      CREATE TABLE user_subscriptions(id varchar PRIMARY KEY DEFAULT gen_random_uuid()::text, user_id varchar NOT NULL REFERENCES users(id), plan_id varchar NOT NULL REFERENCES plans(id),
        status text NOT NULL DEFAULT 'active', current_period_end timestamp NOT NULL, company_id uuid);`);
    await db.query(`INSERT INTO plans VALUES
      ('free','free',0,0,true), ('pro','pro',49,490,true), ('yearly','Annual',0,490,true),
      ('retired','retired',49,490,false), ('zero','starter',0,NULL,true), ('freecaps','FREE',10,100,true)`);

    const cases = [
      // [company, plan, status, period end, role, user active, user deleted, expected]
      [1, 'pro', 'active', LATER, 'owner', true, false, true],
      [2, 'free', 'active', LATER, 'owner', true, false, false],
      [3, 'pro', 'active', EARLIER, 'owner', true, false, false],
      [4, 'pro', 'active', LATER, 'admin', true, false, false],
      [5, 'pro', 'cancelled', LATER, 'owner', true, false, false],
      [6, 'pro', 'active', LATER, 'owner', true, true, false],
      [7, 'pro', 'active', LATER, 'owner', false, false, false],
      [8, 'yearly', 'active', LATER, 'owner', true, false, true],
      [9, 'retired', 'active', LATER, 'owner', true, false, false],
    ];
    for (const [n, plan, status, end, role, active, deleted] of cases) {
      const user = `u${n}`;
      await db.query('INSERT INTO users VALUES($1,$2,$3)', [user, active, deleted]);
      await db.query('INSERT INTO user_company_memberships VALUES($1,$2,$3)', [user, co(n), role]);
      await db.query('INSERT INTO user_subscriptions(user_id,plan_id,status,current_period_end,company_id) VALUES($1,$2,$3,$4,$5)', [user, plan, status, end, co(n)]);
    }
    // A starter plan priced at zero, and a plan named FREE in capitals, are not paid.
    await db.query("INSERT INTO users VALUES('zero',true,false),('caps',true,false),('none',true,false)");
    await db.query("INSERT INTO user_company_memberships VALUES('zero',$1,'owner'),('caps',$2,'owner'),('none',$3,'owner')", [co('a'), co('b'), co('c')]);
    await db.query("INSERT INTO user_subscriptions(user_id,plan_id,current_period_end,company_id) VALUES('zero','zero',$1,$2),('caps','freecaps',$1,$3)", [LATER, co('a'), co('b')]);

    const entitlement = createPaidPlanEntitlement({ db, now: () => NOW });
    for (const [n, , , , , , , expected] of cases) assert.equal(await entitlement.hasPaidPlan(co(n)), expected, `company ${n}`);
    assert.equal(await entitlement.hasPaidPlan(co('a')), false, 'zero-priced plan');
    assert.equal(await entitlement.hasPaidPlan(co('b')), false, 'plan named FREE');
    assert.equal(await entitlement.hasPaidPlan(co('c')), false, 'owner with no subscription');
    assert.equal(await entitlement.hasPaidPlan(co('d')), false, 'unknown business');

    // Same owner, different business: neither another company's paid subscription nor an unbound legacy subscription grants access.
    await db.query("INSERT INTO user_company_memberships VALUES('u1',$1,'owner')", [co('e')]);
    assert.equal(await entitlement.hasPaidPlan(co('e')), false, 'cross-company subscription');
    await db.query("INSERT INTO user_subscriptions(user_id,plan_id,current_period_end) VALUES('u1','pro',$1)", [LATER]);
    assert.equal(await entitlement.hasPaidPlan(co('e')), false, 'unbound subscription');
    assert.equal(await entitlement.hasPaidPlan(co(1)), true, 'explicitly bound subscription');

    // A plan that lapses stops AI at the next check, with no cache.
    await db.query("UPDATE user_subscriptions SET current_period_end=$1 WHERE user_id='u1'", [EARLIER]);
    assert.equal(await entitlement.hasPaidPlan(co(1)), false);
  } finally {
    await db.end();
    await scratch.drop();
  }
});
