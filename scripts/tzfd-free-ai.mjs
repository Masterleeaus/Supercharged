#!/usr/bin/env node
/**
 * Operator commands for the Front Desk Free AI spending cap (issue #542).
 *
 *   node --experimental-transform-types scripts/tzfd-free-ai.mjs pause          stop every Free AI model call now
 *   node --experimental-transform-types scripts/tzfd-free-ai.mjs resume         allow them again
 *   node --experimental-transform-types scripts/tzfd-free-ai.mjs status         pause state, this month's totals
 *   node --experimental-transform-types scripts/tzfd-free-ai.mjs reconcile      settle reservations left open by a crash
 *   node --experimental-transform-types scripts/tzfd-free-ai.mjs report costs.json [YYYY-MM]
 *        all-in cost per active site: metered model spend + the measured bills in costs.json
 *        (see docs/FRONT_DESK_FREE_AI_BUDGET.md for the file's shape)
 *
 * Uses DATABASE_URL, as the server does. The pause row wins over TZFD_FREE_AI_ENABLED only in the off
 * direction: either one being off stops Free AI.
 */
import {readFileSync} from 'node:fs';
import pg from 'pg';
import {createPostgresFreeAiBudgetStore} from '../server/infrastructure/front-desk/budget-store-pg.ts';
import {buildCostReport, createFreeAiMeter, formatAud, monthPeriod, readFreeAiConfig} from '../server/infrastructure/front-desk/free-ai-budget.ts';

const [command, ...args] = process.argv.slice(2);
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(2);
}
const pool = new pg.Pool({connectionString: process.env.DATABASE_URL, max: 2});
const store = createPostgresFreeAiBudgetStore({pool, inTenant: () => { throw new Error('not used by these commands'); }});
const by = process.env.USER || 'operator';

async function totals(period) {
  const {rows} = await pool.query(
    `SELECT
       coalesce(sum(spent_micro) FILTER (WHERE scope = 'global'), 0)::bigint AS spent,
       coalesce(sum(reserved_micro) FILTER (WHERE scope = 'global'), 0)::bigint AS reserved,
       count(*) FILTER (WHERE scope = 'site' AND requests > 0)::int AS sites,
       coalesce(sum(requests) FILTER (WHERE scope = 'site'), 0)::bigint AS requests
     FROM tzfd_ai_budget_ledger WHERE period = $1`,
    [period],
  );
  const r = rows[0];
  return {spent: Number(r.spent), reserved: Number(r.reserved), sites: r.sites, requests: Number(r.requests)};
}

try {
  if (command === 'pause' || command === 'resume') {
    await store.setPaused(command === 'pause', by);
    console.log(command === 'pause' ? 'Free AI is paused. Sites get allowance_exhausted (paused) and fall back to local answers.' : 'Free AI pause lifted.');
  } else if (command === 'status') {
    const period = monthPeriod(Date.now());
    const t = await totals(period);
    const config = readFreeAiConfig(process.env);
    console.log(JSON.stringify({
      period, paused: await store.isPaused(), envEnabled: config.enabled,
      caps: {site: formatAud(config.siteCapMicro), company: formatAud(config.companyCapMicro), global: formatAud(config.globalCapMicro), siteRequests: config.siteRequestsPerMonth},
      spent: formatAud(t.spent), reserved: formatAud(t.reserved), sitesUsing: t.sites, requests: t.requests,
    }, null, 2));
  } else if (command === 'reconcile') {
    const meter = createFreeAiMeter({store, config: readFreeAiConfig(process.env)});
    console.log(`Settled ${await meter.sweepStale(true)} stale reservation(s) at their estimate.`);
  } else if (command === 'report') {
    const [file, periodArg] = args;
    if (!file) throw new Error('usage: report costs.json [YYYY-MM]');
    const period = periodArg ?? monthPeriod(Date.now());
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error('period must be YYYY-MM');
    const inputs = JSON.parse(readFileSync(file, 'utf8'));
    const t = await totals(period);
    if (inputs.activeSites === undefined) inputs.activeSites = t.sites;
    console.log(JSON.stringify(buildCostReport(period, t.spent + t.reserved, inputs), null, 2));
  } else {
    console.error('commands: pause | resume | status | reconcile | report costs.json [YYYY-MM]');
    process.exitCode = 2;
  }
} finally {
  await pool.end();
}
