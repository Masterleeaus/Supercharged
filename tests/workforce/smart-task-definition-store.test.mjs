import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDefinitionStore } from '../../server/workforce/smart-tasks/definition-store.ts';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const draft = {
  id: 'quote-follow-up', version: '1.0.0', name: 'Follow up quote', objective: 'Draft a follow up for a quote.',
  team: 'sales', trigger: { type: 'manual' }, steps: [{ id: 'draft', kind: 'action', action: 'messages.draft' }],
  timeoutMs: 10000, maxAttempts: 2, escalation: { action: 'staff_tasks.create' },
};

// This is a SQL contract double, not a PostgreSQL transaction or RLS proof.
function database() {
  const heads = new Map(), versions = new Map();
  const calls = [];
  return { calls, async query(sql,args) {
    calls.push({sql,args});
    const [company_id,task_id] = args;
    const key = company_id + ':' + task_id;
    const old = heads.get(key);
    const ret = row => ({ rows: row ? [structuredClone(row)] : [], rowCount: row ? 1 : 0 });
    if (sql.startsWith('WITH h AS (INSERT')) {
      if (old) return ret(null);
      const row = {company_id,task_id,current_version:args[2],owner_user_id:args[3],state:'draft',revision:1};
      heads.set(key,row); versions.set(key+':'+args[2],JSON.parse(args[4])); return ret(row);
    }
    if (sql.startsWith('WITH h AS (UPDATE')) {
      if (!old || old.revision !== args[2] || old.current_version !== args[3] || !['draft','paused'].includes(old.state)) return ret(null);
      const row = {...old,current_version:args[4],revision:old.revision+1};
      heads.set(key,row); versions.set(key+':'+args[4],JSON.parse(args[5])); return ret(row);
    }
    if (sql.startsWith('UPDATE')) {
      if (!old || old.revision !== args[2] || !args[3].includes(old.state)) return ret(null);
      const row = {...old,state:args[4],revision:old.revision+1};
      heads.set(key,row); return ret(row);
    }
    if (sql.startsWith('SELECT h.')) return ret(old ? {...old,definition:versions.get(key+':'+old.current_version)} : null);
    const definition = versions.get(key+':'+args[2]);
    return ret(definition ? {company_id,task_id,version:args[2],definition} : null);
  }};
}

test('create starts in draft, survives store recreation, and snapshots are independent', async () => {
  const db = database(), store = createDefinitionStore(db);
  const head = await store.create(A,'owner-1',draft);
  assert.equal(head.state,'draft');
  assert.equal(head.revision,1);
  assert.equal(await store.create(A,'owner-2',draft),null);
  const restarted = createDefinitionStore(db);
  const read = await restarted.current(A,draft.id);
  assert.deepEqual(read.definition,draft);
  read.definition.name = 'changed locally';
  assert.equal((await restarted.current(A,draft.id)).definition.name,draft.name);
  assert.match(db.calls[0].sql,/ON CONFLICT \(company_id,task_id\) DO NOTHING/);
});

test('edits require a paused or draft head and exact revision; history stays immutable', async () => {
  const db = database(), store = createDefinitionStore(db);
  let head = await store.create(A,'owner-1',draft);
  head = await store.move(A,draft.id,head.revision,'active');
  const edit = {...draft,version:'1.1.0',name:'Improved follow up'};
  assert.equal(await store.replace(A,'owner-1',head,edit),null);
  head = await store.move(A,draft.id,head.revision,'paused');
  const [a,b] = await Promise.all([store.replace(A,'owner-1',head,edit),store.replace(A,'owner-1',head,{...edit,version:'1.2.0'})]);
  assert.equal([a,b].filter(Boolean).length,1);
  const updated = a ?? b;
  assert.equal(updated.state,'paused');
  assert.deepEqual(await store.historical(A,draft.id,'1.0.0'),draft);
  assert.equal((await store.current(A,draft.id)).definition.version,updated.currentVersion);
  assert.equal(await store.move(A,draft.id,head.revision,'active'),null);
  const active = await store.move(A,draft.id,updated.revision,'active');
  const cancelled = await store.move(A,draft.id,active.revision,'cancelled');
  assert.equal(await store.move(A,draft.id,cancelled.revision,'active'),null);
});

test('company isolation and invalid authority fail closed before SQL', async () => {
  const db = database(), store = createDefinitionStore(db);
  const head = await store.create(A,'owner-1',draft);
  assert.equal(await store.current(B,draft.id),null);
  assert.equal(await store.historical(B,draft.id,'1.0.0'),null);
  assert.equal(await store.move(B,draft.id,head.revision,'active'),null);
  const count = db.calls.length;
  for (const bad of [{...draft,companyId:B},{...draft,state:'active'},{...draft,ownerUserId:'other'},{...draft,version:'01.0.0'},{...draft,steps:[]}]) {
    await assert.rejects(store.create(A,'owner-1',bad),TypeError);
  }
  await assert.rejects(store.replace(B,'owner-1',head,{...draft,version:'1.0.1'}),TypeError);
  await assert.rejects(store.replace(A,'owner-1',head,draft),TypeError);
  await assert.rejects(store.create('invalid','owner-1',draft),TypeError);
  assert.equal(db.calls.length,count);
});

test('corrupt persisted tenant or definition identity is rejected and DB failures propagate', async () => {
  const wrong = createDefinitionStore({async query() {return {rows:[{company_id:B,task_id:draft.id,version:'1.0.0',definition:draft}],rowCount:1};}});
  await assert.rejects(wrong.historical(A,draft.id,'1.0.0'),/scope mismatch/);
  const failed = createDefinitionStore({async query() {throw new Error('database unavailable');}});
  await assert.rejects(failed.create(A,'owner-1',draft),/database unavailable/);
});

test('migration candidate enforces version identity and protected history', () => {
  const up = readFileSync(new URL('../../migrations/candidates/smart_task_definitions.sql',import.meta.url),'utf8');
  const down = readFileSync(new URL('../../migrations/candidates/smart_task_definitions.down.sql',import.meta.url),'utf8');
  assert.match(up,/PRIMARY KEY\(company_id,task_id,version\)/);
  assert.equal((up.match(/FORCE ROW LEVEL SECURITY/g) ?? []).length,2);
  assert.match(up,/DEFERRABLE INITIALLY DEFERRED/);
  assert.match(up,/NEW.revision<>OLD.revision\+1/);
  assert.doesNotMatch(up,/GRANT (?:UPDATE[^;]*ON public.smart_task_definitions|DELETE|TRUNCATE|ALL)/);
  assert.match(down,/SET LOCAL row_security = off/);
  assert.match(down,/ERRCODE='55000'/);
});
