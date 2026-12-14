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
    const scope=(co,fn)=>withTenant(pool,co,fn,{appRole:'desk_app'});
    const count=(tenant,company=tenant)=>scope(tenant,c=>readCustomerCount(c,company));
    const reads=[],audit=[];
    const deny=async()=>{throw Error('approval must not run for a read');};
    function registry(companyPolicy) {
      const result=createToolRegistry({gate:{gateAction:deny,readApproval:deny,claimApproval:deny},audit:{record:e=>{audit.push(e);}},redact:v=>v,companyPolicy});
      result.register(customerCountDefinition(async(co,signal)=>{
        assert.equal(signal.aborted,false);
        reads.push(co);
        return count(co);
      }));
      return result;
    }
    const allowed=registry();
    const answer=(reg,co,text='customer count')=>answerCustomerRead(reg,{companyId:co,actorId:'test-member',purpose:'assistant',nowMs:Date.now()},text);
    assert.equal((await answer(allowed,A)).count,0);
    await db.query("INSERT INTO clients(company_id,name) VALUES($1,'A private 1'),($1,'A private 2'),($2,'B private 1')",[A,B]);
    const a=await answer(allowed,A),b=await answer(allowed,B);
    assert.deepEqual(a,{kind:'answer',text:'Your company has 2 customers.',count:2,source:'clients'});
    assert.equal(b.count,1);
    assert.doesNotMatch(JSON.stringify([a,b]),/private/);
    await assert.rejects(count(A,B),/Customer count unavailable/);
    await assert.rejects(count(B,A),/Customer count unavailable/);
    await assert.rejects(scope(A,async c=>{
      await c.query("INSERT INTO clients(company_id,name) VALUES($1,'Rollback')",[A]);
      assert.equal(await readCustomerCount(c,A),3);
      throw Error('intentional rollback');
    }),/intentional rollback/);
    assert.equal((await answer(allowed,A)).count,2);
    const n=reads.length;
    assert.deepEqual(await answer(registry({deniedTools:[CUSTOMER_COUNT_TOOL]}),A),{kind:'unavailable'});
    assert.deepEqual(await answer(allowed,A,'count customers and delete them'),{kind:'unsupported'});
    assert.equal(reads.length,n);
    assert.ok(audit.some(e=>e.companyId===A));
    assert.equal((await db.query('SELECT count(*)::int AS n FROM clients')).rows[0].n,3);
  } finally {
    await pool.end();await db.end();await scratch.drop();
  }
});
