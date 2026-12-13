/** Real PostgreSQL fixture for the company-table RLS test. CI-only or disposable databases. */
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { tenantRlsUrl } from '../../../scripts/tenant-rls-prepare.mjs';

export const enabled =
  process.env.TENANT_PG_DISPOSABLE === 'true' && Boolean(process.env.TENANT_PG_INTEGRATION_URL);

export function tenantRlsPool() {
  if (!enabled) throw new Error('Disposable tenant RLS PostgreSQL fixture must be explicitly enabled');
  return new pg.Pool({ connectionString: tenantRlsUrl(process.env.TENANT_PG_INTEGRATION_URL), max: 4 });
}

const BASE_TIME = Date.UTC(2026, 0, 1, 9);

// Numbers default to 2 and timestamps rise with column order, so common CHECKs hold
// (quantity >= 1, installments >= 2, ends_at > starts_at).
function literalFor(col) {
  const t = col.data_type;
  if (col.udt_name === 'uuid') return randomUUID();
  if (t === 'USER-DEFINED' && col.enum_first) return col.enum_first;
  if (col.udt_name === 'vector') return `[${Array(col.vector_dims > 0 ? col.vector_dims : 3).fill(0).join(',')}]`;
  if (t === 'ARRAY') return '{}';
  if (t === 'boolean') return false;
  if (/^(integer|smallint|bigint|numeric|real|double precision)$/.test(t)) return 2;
  if (t === 'date') return '2026-01-01';
  if (/^time( |$)/.test(t)) return '12:00:00';
  if (/^timestamp/.test(t)) return new Date(BASE_TIME + col.ordinal * 3_600_000).toISOString();
  if (t === 'json' || t === 'jsonb') return '{}';
  if (t === 'bytea') return Buffer.from([0]);
  if (t === 'inet' || t === 'cidr') return '127.0.0.1';
  if (t === 'interval') return '1 hour';
  const text = `t${randomUUID().replace(/-/g, '')}`;
  return col.character_maximum_length ? text.slice(0, col.character_maximum_length) : text;
}

/** Reads what a row of this table needs: NOT NULL columns with no default, enum labels, CHECK literals. */
export async function describeTable(client, table) {
  const cols = (await client.query(
    `SELECT c.column_name, c.ordinal_position AS ordinal, c.data_type, c.udt_name, c.is_nullable, c.column_default, c.character_maximum_length,
            (SELECT e.enumlabel FROM pg_enum e JOIN pg_type ty ON ty.oid = e.enumtypid
              WHERE ty.typname = c.udt_name ORDER BY e.enumsortorder LIMIT 1) AS enum_first,
            (SELECT a.atttypmod FROM pg_attribute a WHERE a.attrelid = format('public.%I', c.table_name)::regclass
              AND a.attname = c.column_name) AS vector_dims
       FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = $1 ORDER BY c.ordinal_position`, [table])).rows;
  const checks = (await client.query(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = format('public.%I', $1::text)::regclass AND contype = 'c'`, [table])).rows.map((r) => r.def);
  for (const def of checks) {
    // CHECK ((a IS NULL) <> (b IS NULL)): exactly one must be set, so fill the first.
    const oneOf = def.match(/\((\w+) IS NULL\) <> \((\w+) IS NULL\)/);
    if (oneOf) { const col = cols.find((c) => c.column_name === oneOf[1]); if (col) col.force = true; }
  }
  for (const col of cols) {
    const def = checks.find((d) => new RegExp(`\\b${col.column_name}\\b`).test(d) && /'[^']*'::/.test(d));
    if (def) col.check_first = def.match(/'([^']*)'::/)[1];
  }
  return cols;
}

/** Builds an INSERT for one row owned by companyId, filling only the columns a row must have. */
export function rowInsert(table, cols, companyId) {
  const names = [];
  const values = [];
  for (const col of cols) {
    if (col.column_name === 'company_id') { names.push('company_id'); values.push(companyId); continue; }
    if (!col.force && (col.is_nullable === 'YES' || col.column_default !== null)) continue;
    names.push(col.column_name);
    values.push(col.check_first ?? literalFor(col));
  }
  const quoted = names.map((n) => `"${n}"`).join(', ');
  const params = names.map((_, i) => `$${i + 1}`).join(', ');
  return { text: `INSERT INTO public."${table}" (${quoted}) VALUES (${params})`, values };
}
