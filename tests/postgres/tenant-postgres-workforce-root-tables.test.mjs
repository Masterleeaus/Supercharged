/**
 * Issue #254: closes the eight TODO items that tenant-postgres-workforce.test.mjs left open on real PostgreSQL.
 *
 *  1. The six root workforce tables (clients, inventory_items, purchase_orders, crew_rosters, timesheets,
 *     business_hours) have no parent row, so a composite foreign key cannot pin them to a company. Part 1 checks what
 *     the schema does pin instead: company_id is NOT NULL and references companies, (company_id, id) is unique, and
 *     every foreign key in the database that points at the table carries company_id too, so no row can reference
 *     another company's root row.
 *  2. Part 2 runs the real write tools that touch a root table as company B against company A's rows.
 *  3. Part 3 covers the two handler reads that had no test: inventory_items through inventory.list and
 *     inventory.stock.list, and staff_tasks (and purchase_orders) through the reports.weekly_summary counts. It also
 *     runs the two tools that write staff_tasks with company A's job and visit as company B.
 *
 * This file seeds its own two companies with fresh ids, because node --test runs files in parallel and
 * tenant-postgres-workforce.test.mjs owns the fixed A and B ids. Only these two companies' rows are created or deleted.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { createGroup01ToolDefinitions } from '../../server/workforce/tools/handlers/group-01.ts';
import { createGroup03ToolDefinitions } from '../../server/workforce/tools/handlers/group-03.ts';
import { createGroup04ToolDefinitions } from '../../server/workforce/tools/handlers/group-04.ts';
import { createGroupMissingToolDefinitions } from '../../server/workforce/tools/handlers/group-missing.ts';
import { enabled } from './tenant-postgres-support.mjs';
import { ROOT_TABLES, WORKFORCE_ROWS } from './tenant-postgres-workforce-support.mjs';

const connectionString = process.env.TENANT_PG_INTEGRATION_URL;
const FK_VIOLATION = '23503';

async function seedCompany(pool, companyId, name) {
  await pool.query('INSERT INTO companies (id, name) VALUES ($1, $2)', [companyId, name]);
  const refs = {};
  for (const [table, ref, values] of WORKFORCE_ROWS) {
    const id = randomUUID();
    refs[ref] = id;
    const resolved = {};
    for (const [column, value] of Object.entries(values)) {
      resolved[column] = typeof value === 'string' && value.startsWith('@') ? refs[value.slice(1)] : value;
    }
    const columns = ['company_id', 'id', ...Object.keys(resolved)];
    const params = [companyId, id, ...Object.values(resolved)];
    const placeholders = columns.map((_, i) => `$${i + 1}`).join(', ');
    await pool.query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`, params);
  }
  return refs;
}

async function clearCompanies(pool, ids) {
  // Children first, so RESTRICT foreign keys inside the company do not block the delete.
  for (const [table] of [...WORKFORCE_ROWS].reverse()) {
    await pool.query(`DELETE FROM ${table} WHERE company_id = ANY($1::uuid[])`, [ids]);
  }
  await pool.query('DELETE FROM companies WHERE id = ANY($1::uuid[])', [ids]);
}

function tool(defs, id) {
  const def = defs.find((d) => d.id === id);
  assert.ok(def, `tool ${id} is registered`);
  return def;
}

/** Runs fn with a client inside a transaction that is always rolled back, so control writes leave nothing behind. */
async function inRolledBackTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    return await fn(client);
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
  }
}

/** Expects the call to fail on a foreign key, inside a savepoint so the transaction stays usable. */
async function expectForeignKeyRefusal(client, call, message) {
  await client.query('SAVEPOINT attempt');
  await assert.rejects(call(), (error) => error.code === FK_VIOLATION, message);
  await client.query('ROLLBACK TO SAVEPOINT attempt');
}

// Part 1: the schema guarantees that stand in for a parent key on root tables.
describe('PostgreSQL workforce root tables: schema pins every row and every reference to one company', { skip: !enabled }, () => {
  let pool;

  before(() => {
    pool = new pg.Pool({ connectionString, max: 2 });
  });

  after(async () => {
    await pool.end();
  });

  for (const table of ROOT_TABLES) {
    it(`${table}: company_id is required, (company_id, id) is unique, and every reference carries company_id`, async () => {
      const column = (await pool.query(
        `SELECT is_nullable FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = $1 AND column_name = 'company_id'`,
        [table],
      )).rows[0];
      assert.ok(column, `${table} has a company_id column`);
      assert.equal(column.is_nullable, 'NO', `${table}.company_id is NOT NULL`);

      const constraints = (await pool.query(
        `SELECT con.contype,
                confrel.relname AS references_table,
                ARRAY(SELECT att.attname::text FROM unnest(con.conkey) WITH ORDINALITY k(attnum, ord)
                        JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k.attnum
                       ORDER BY k.ord) AS columns
           FROM pg_constraint con
           JOIN pg_class rel ON rel.oid = con.conrelid
           LEFT JOIN pg_class confrel ON confrel.oid = con.confrelid
          WHERE rel.relname = $1 AND rel.relnamespace = current_schema()::regnamespace`,
        [table],
      )).rows;
      assert.ok(
        constraints.some((c) => c.contype === 'f' && c.references_table === 'companies'
          && c.columns.length === 1 && c.columns[0] === 'company_id'),
        `${table}.company_id references companies`,
      );
      assert.ok(
        constraints.some((c) => (c.contype === 'u' || c.contype === 'p')
          && [...c.columns].sort().join(',') === 'company_id,id'),
        `${table} has a unique (company_id, id) key for children to reference`,
      );

      // Every foreign key anywhere that points at this table must pair company_id with company_id.
      const inbound = (await pool.query(
        `SELECT con.conname, child.relname AS child_table,
                ARRAY(SELECT a.attname::text FROM unnest(con.conkey) WITH ORDINALITY k(attnum, ord)
                        JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum ORDER BY k.ord) AS child_columns,
                ARRAY(SELECT a.attname::text FROM unnest(con.confkey) WITH ORDINALITY k(attnum, ord)
                        JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum ORDER BY k.ord) AS parent_columns
           FROM pg_constraint con
           JOIN pg_class parent ON parent.oid = con.confrelid
           JOIN pg_class child ON child.oid = con.conrelid
          WHERE con.contype = 'f' AND parent.relname = $1 AND parent.relnamespace = current_schema()::regnamespace`,
        [table],
      )).rows;
      for (const fk of inbound) {
        const at = fk.parent_columns.indexOf('company_id');
        assert.ok(at >= 0, `${fk.child_table}.${fk.conname} references ${table} without company_id`);
        assert.equal(fk.child_columns[at], 'company_id',
          `${fk.child_table}.${fk.conname} pairs ${table}.company_id with ${fk.child_columns[at]}, not company_id`);
      }
    });
  }
});

// Parts 2 and 3: real handlers, company B against company A's seeded rows.
describe('PostgreSQL workforce root tables: handlers keep company B away from company A', { skip: !enabled }, () => {
  const A = randomUUID();
  const B = randomUUID();
  let pool;
  let refs;
  let defs01;
  let defs03;
  let defs04;
  let defsMissing;

  before(async () => {
    pool = new pg.Pool({ connectionString, max: 4 });
    refs = await seedCompany(pool, A, 'Root tables company A');
    await pool.query('INSERT INTO companies (id, name) VALUES ($1, $2)', [B, 'Root tables company B']);
    defs01 = createGroup01ToolDefinitions({ db: pool });
    defs03 = createGroup03ToolDefinitions({ sql: pool });
    defs04 = createGroup04ToolDefinitions({ db: pool });
    defsMissing = createGroupMissingToolDefinitions(pool);
  });

  after(async () => {
    await clearCompanies(pool, [A, B]);
    await pool.end();
  });

  const ctx = (companyId, db) => ({ companyId, signal: AbortSignal.timeout(10_000), ...(db ? { db } : {}) });

  // Part 2: write tools on root tables.
  it('crew_rosters: company B cannot update company A\'s roster through crew_rosters.update', async () => {
    await inRolledBackTransaction(pool, async (client) => {
      const update = tool(defs01, 'crew_rosters.update');
      const asB = await update.handler({ id: refs.crewRoster, teamName: 'Taken by B' }, ctx(B, client));
      assert.deepEqual(asB, { updated: false }, 'company B was told nothing was updated');
      const row = (await client.query('SELECT company_id, team_name FROM crew_rosters WHERE id = $1', [refs.crewRoster])).rows[0];
      assert.equal(row.company_id, A);
      assert.equal(row.team_name, 'Team A', 'company A\'s roster is unchanged');
      // Control: company A can update its own roster through the same tool.
      const asA = await update.handler({ id: refs.crewRoster, teamName: 'Team A renamed' }, ctx(A, client));
      assert.equal(asA.updated, true, 'company A updates its own roster');
    });
  });

  it('timesheets: company B cannot flag company A\'s timesheet through timesheet_flags.create', async () => {
    await inRolledBackTransaction(pool, async (client) => {
      const flag = tool(defs04, 'timesheet_flags.create');
      await expectForeignKeyRefusal(client,
        () => flag.handler({ timesheetId: refs.timesheet, reason: 'B flags A' }, ctx(B, client)),
        'flagging another company\'s timesheet is refused by the composite key');
      const asA = await flag.handler({ timesheetId: refs.timesheet, reason: 'A flags A' }, ctx(A, client));
      assert.equal(asA.created, true, 'company A flags its own timesheet');
    });
  });

  it('clients: company B cannot open a dispute on company A\'s client through disputes.create', async () => {
    await inRolledBackTransaction(pool, async (client) => {
      const create = tool(defs01, 'disputes.create');
      await expectForeignKeyRefusal(client,
        () => create.handler({ clientId: refs.client, summary: 'B disputes A' }, ctx(B, client)),
        'a dispute on another company\'s client is refused by the composite key');
      const asA = await create.handler({ clientId: refs.client, summary: 'A disputes A' }, ctx(A, client));
      assert.equal(asA.created, true, 'company A opens a dispute on its own client');
    });
  });

  // Part 3: handler reads that had no test, and the two staff_tasks writers.
  for (const [toolId, defs] of [['inventory.list', () => defs01], ['inventory.stock.list', () => defsMissing]]) {
    it(`inventory_items: company B reads no company A row through ${toolId}`, async () => {
      const list = tool(defs(), toolId);
      const asB = await list.handler({}, ctx(B));
      assert.ok(!JSON.stringify(asB).includes(refs.inventoryItem), `${toolId} leaked company A's stock row to company B`);
      // Control: company A sees its own row through the same tool, so the empty result is not a broken fixture.
      const asA = await list.handler({}, ctx(A));
      assert.ok(JSON.stringify(asA).includes(refs.inventoryItem), `${toolId} did not return company A's own stock row`);
    });
  }

  it('staff_tasks and purchase_orders: company B counts none of company A\'s open rows in reports.weekly_summary', async () => {
    const summary = tool(defs03, 'reports.weekly_summary');
    const asB = await summary.handler({}, ctx(B));
    assert.equal(asB.openStaffTasks, 0, 'company B counts no open staff tasks');
    assert.equal(asB.openPurchaseOrders, 0, 'company B counts no open purchase orders');
    const asA = await summary.handler({}, ctx(A));
    assert.equal(asA.openStaffTasks, 1, 'company A counts its own open staff task');
    assert.equal(asA.openPurchaseOrders, 1, 'company A counts its own draft purchase order');
  });

  for (const [toolId, defs, params] of [
    ['staff_tasks.create', () => defs04, (job) => ({ title: 'Task from B', ...job })],
    ['safety.escalate_to_human', () => defs03, (job) => ({ title: 'Escalation from B', description: 'Cross-company', ...job })],
  ]) {
    it(`staff_tasks: company B cannot attach a task to company A's job or visit through ${toolId}`, async () => {
      await inRolledBackTransaction(pool, async (client) => {
        const create = tool(defs(), toolId);
        await expectForeignKeyRefusal(client,
          () => create.handler(params({ workOrderId: refs.workOrder }), ctx(B, client)),
          `${toolId} with another company's job is refused`);
        await expectForeignKeyRefusal(client,
          () => create.handler(params({ visitId: refs.visit }), ctx(B, client)),
          `${toolId} with another company's visit is refused`);
        const leaked = (await client.query('SELECT count(*)::int AS n FROM staff_tasks WHERE company_id = $1', [B])).rows[0].n;
        assert.equal(leaked, 0, 'no staff task was written for company B');
        // Control: company A attaches a task to its own job and visit.
        await create.handler(params({ workOrderId: refs.workOrder, visitId: refs.visit }), ctx(A, client));
        const own = (await client.query('SELECT count(*)::int AS n FROM staff_tasks WHERE company_id = $1', [A])).rows[0].n;
        assert.equal(own, 2, 'company A now has its seeded task and the new one');
      });
    });
  }
});
