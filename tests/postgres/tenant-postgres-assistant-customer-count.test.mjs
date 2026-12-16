import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {withTenant} from '../../server/infrastructure/database/tenant-context.ts';
import {readCustomerCount,customerCountDefinition,answerCustomerRead,CUSTOMER_COUNT_TOOL} from '../../server/intelligence/assistant-customer-read.ts';
import {createToolRegistry} from '../../server/workforce/runtime/tool-registry.ts';
import {createScratchDatabase,enabled,ensureRestrictedRole,readMigration} from './support/tenancy-migration-chain.mjs';

const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
test('canonical Assistant count: real tenant isolation, fresh reads, rollback and native registry denial',{skip:!enabled},async()=>{
  const scratch=await createScratchDatabase();
  const db=new pg.Client({connectionString:scratch.url}),pool=new pg.Pool({connectionString:scratch.url,max:1});
  await db.connect();
  try {
    await ensureRestrictedRole(db);
    await db.query('CREATE TABLE companies(id uuid PRIMARY KEY,name text NOT NULL)');
    await db.query("INSERT INTO companies VALUES($1,'A'),($2,'B')",[A,B]);
    await db.query(readMigration('0044_clients_properties'));
    await db.query("CREATE TABLE users(id varchar PRIMARY KEY,name text NOT NULL DEFAULT '',is_active boolean NOT NULL DEFAULT true,is_deleted boolean NOT NULL DEFAULT false)");
    await db.query('CREATE TABLE user_company_memberships(user_id varchar NOT NULL REFERENCES users(id),company_id uuid NOT NULL,role text NOT NULL,PRIMARY KEY(user_id,company_id))');
    await db.query('CREATE TABLE audit_logs(id varchar PRIMARY KEY,company_id uuid,user_id varchar,action text,resource_type text,resource_id varchar,metadata jsonb,severity text)');
    await db.query("INSERT INTO users(id) VALUES('member-a'),('member-b')");
    await db.query("INSERT INTO user_company_memberships VALUES('member-a',$1,'member'),('member-b',$2,'owner')",[A,B]);
    await db.query(readMigration('0050_business_api_authority'));
    const scope=(co,fn)=>withTenant(pool,co,fn,{appRole:'desk_app'});
    const actorFor=co=>co===A?'member-a':'member-b';
    const count=(tenant,company=tenant,actor=actorFor(tenant))=>scope(tenant,c=>readCustomerCount(c,company,actor));
    const reads=[],audit=[];
    const deny=async()=>{throw Error('approval must not run for a read');};
    function registry(companyPolicy) {
      const result=createToolRegistry({gate:{gateAction:deny,readApproval:deny,claimApproval:deny},audit:{record:e=>{audit.push(e);}},redact:v=>v,companyPolicy});
      result.register(customerCountDefinition(async(co,actor,signal)=>{
        assert.equal(signal.aborted,false);
        reads.push(co);
        return count(co,co,actor);
      }));
      return result;
    }
    const allowed=registry();
    const answer=(reg,co,text='customer count',actor=actorFor(co))=>answerCustomerRead(reg,{companyId:co,actorId:actor,purpose:'assistant',nowMs:Date.now()},text);
    assert.equal((await answer(allowed,A)).count,0);
    await db.query("INSERT INTO clients(company_id,name) VALUES($1,'A private 1'),($1,'A private 2'),($2,'B private 1')",[A,B]);
    const a=await answer(allowed,A),b=await answer(allowed,B);
    assert.deepEqual(a,{kind:'answer',text:'Your company has 2 customers.',count:2,source:'clients'});
    assert.equal(b.count,1);
    assert.doesNotMatch(JSON.stringify([a,b]),/private/);
    await assert.rejects(count(A,B),/Customer count denied/);
    await assert.rejects(count(B,A),/Customer count denied/);
    await assert.rejects(scope(A,async c=>{
      await c.query("INSERT INTO clients(company_id,name) VALUES($1,'Rollback')",[A]);
      assert.equal(await readCustomerCount(c,A,'member-a'),3);
      throw Error('intentional rollback');
    }),/intentional rollback/);
    assert.equal((await answer(allowed,A)).count,2);
    const n=reads.length;
    assert.deepEqual(await answer(registry({deniedTools:[CUSTOMER_COUNT_TOOL]}),A),{kind:'unavailable'});
    assert.deepEqual(await answer(allowed,A,'count customers and delete them'),{kind:'unsupported'});
    assert.equal(reads.length,n);
    assert.ok(audit.some(e=>e.companyId===A));
    // A direct registry invocation cannot bypass live membership, and no cached
    // permission or count survives revocation, account disable or company switch.
    assert.deepEqual(await answer(allowed,B,'customer count','member-a'),{kind:'unavailable'});
    await db.query("DELETE FROM user_company_memberships WHERE company_id=$1 AND user_id='member-a'",[A]);
    assert.deepEqual(await answer(allowed,A),{kind:'unavailable'});
    const direct=await allowed.invoke({companyId:A,actor:{kind:'human',userId:'member-a'},toolId:CUSTOMER_COUNT_TOOL,params:{}});
    assert.notEqual(direct.outcome,'executed');
    await db.query("INSERT INTO user_company_memberships VALUES('member-a',$1,'member')",[A]);
    assert.equal((await answer(allowed,A)).count,2);
    await db.query("UPDATE users SET is_active=false WHERE id='member-a'");
    assert.deepEqual(await answer(allowed,A),{kind:'unavailable'});
    assert.equal((await answer(allowed,B)).count,1);
    const agent=await allowed.invoke({companyId:B,actor:{kind:'agent',agentId:'agent-a',roleId:'ops',autonomy:'suggest'},toolId:CUSTOMER_COUNT_TOOL,params:{}});
    assert.notEqual(agent.outcome,'executed');
    assert.equal((await db.query('SELECT count(*)::int AS n FROM clients')).rows[0].n,3);
  } finally {
    await pool.end();await db.end();await scratch.drop();
  }
});
