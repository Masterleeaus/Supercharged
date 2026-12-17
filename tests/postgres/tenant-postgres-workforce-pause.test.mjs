import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import express from 'express';
import { createScratchDatabase, enabled, readMigration } from './support/tenancy-migration-chain.mjs';
import { loadRoleCatalogue } from '../../server/workforce/catalogue/loader.ts';
import { createPgRoster } from '../../server/workforce/pg-roster.ts';
import { createWorkforceAdminRouter } from '../../server/workforce/runtime/workforce-admin-routes.ts';
import { createControlState, canStartWork } from '../../server/workforce/runtime/controls.ts';
import { requireCompanyScope } from '../../server/middleware/company-scope.ts';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const id = 'sales-team-lead';
test('mounted pause/resume survives a new router and pool; stale or foreign transitions cannot reopen retired agents', {skip: !enabled}, async () => {
  const scratch = await createScratchDatabase();
  const mounted = new Set();
  const catalogue = await loadRoleCatalogue(fileURLToPath(new URL('../../server/workforce/catalogue/roles/', import.meta.url)));
  async function mount() {
    const pool = new pg.Pool({connectionString: scratch.url, max: 4});
    const roster = createPgRoster({db: pool, catalogue});
    const controls = {state: createControlState()};
    const app = express();
    app.use(express.json());
    app.use(createWorkforceAdminRouter({roster, controls, isRosterAgent: async (co, agent) => !!(await roster.getAgent(co, agent)), getRuns: () => []}, {
      authenticate(req, _res, next) { const companyId = req.headers['x-test-company']; req.userId = 'synthetic-admin'; req.user = {id: req.userId, companyId}; next(); },
      requireAdmin(_req, _res, next) { next(); },
      requireCompanyScope: requireCompanyScope()
    }));
    app.use((_error, _req, res, _next) => res.status(503).json({error:'test route failed'}));
    const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    const close = async () => { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); await pool.end(); mounted.delete(close); };
    mounted.add(close);
    const call = async (co, action) => {
      const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/workforce/agents/' + id + '/' + action, {method:'POST', headers:{'x-test-company':co}});
      return {status:response.status, body:await response.json()};
    };
    return {roster, controls, call, pool, close};
  }
  try {
    const initial = await mount();
    // Extract the actual registered production DDL, not a test-specific table.
    const ddl = readMigration('0055_fresh_install_schema_parity').match(/CREATE TABLE IF NOT EXISTS public\.workforce_agents\s*\([\s\S]*?\n\);/);
    assert.ok(ddl);
    await initial.pool.query(ddl[0]);
    for (const companyId of [A,B]) assert.equal((await initial.roster.createAgent({companyId,agentId:id,roleId:id,teamId:'sales',channels:['chat'],permissions:[],autonomy:'assist'})).ok,true);
    const paused = await initial.call(A,'pause');
    assert.equal(paused.status,200);
    assert.equal((await initial.roster.getAgent(A,id)).status,'paused');
    assert.equal((await initial.roster.getAgent(B,id)).status,'active');
    assert.equal(canStartWork(initial.controls.state,A,id).allowed,false);
    const restarted = await mount();
    assert.equal((await restarted.roster.listAgents(A)).filter(a=>a.status==='active').length,0);
    assert.equal((await restarted.call(A,'pause')).status,409);
    // A refused request must not mutate local state. The persisted roster is the
    // authority after restart, not the unseeded in-memory default.
    assert.equal(restarted.controls.state.agents.size,0);
    assert.equal((await restarted.roster.getAgent(A,id)).status,'paused');
    assert.equal((await restarted.call(B,'resume')).status,409);
    assert.equal((await restarted.call(A,'resume')).status,200);
    assert.equal((await initial.roster.getAgent(A,id)).status,'active');
    // Keep the first router alive with its stale cached pause.
    assert.equal((await initial.call(A,'pause')).status,200);
    assert.equal((await restarted.roster.getAgent(A,id)).status,'paused');
    await initial.close();
    const fresh = await mount();
    assert.equal((await fresh.call(A,'resume')).status,200);
    assert.equal((await restarted.roster.getAgent(A,id)).status,'active');
    assert.equal((await restarted.call(A,'retire')).status,200);
    assert.equal((await restarted.call(A,'resume')).status,409);
    assert.equal((await restarted.roster.getAgent(A,id)).status,'retired');
    assert.equal((await restarted.roster.getAgent(B,id)).status,'active');
    assert.equal((await restarted.roster.listAgents(A)).length,1);
  } finally { await Promise.all([...mounted].map(close=>close())); await scratch.drop(); }
});
