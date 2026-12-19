// Canonical outstanding-quote count for Smart Tasks (#613, quotes.outstanding_summary).
// Caller must establish a live authorized withTenant transaction (app.company_id pinned).
// Counts only canonical estimates in status 'sent', sent at least QUOTE_FOLLOW_UP_AGE_DAYS ago,
// that have an expiry date which has not passed. Missing sent_at is not evidence of sending. A quote sent today is not yet due a follow-up.
// A sent quote with no expires_at is not outstanding and is never counted (owner decision).
// Read-only: no customer contact data, no state changes, no model call.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_COUNT = Number.MAX_SAFE_INTEGER;
export const QUOTE_FOLLOW_UP_AGE_DAYS = 3;

function safeCount(value) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value)) throw Error('Invalid outstanding quote count');
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > MAX_COUNT) throw Error('Outstanding quote count exceeds safe integer range');
  return parsed;
}

export async function countOutstandingQuotes(client, companyId) {
  if (typeof companyId !== 'string' || !UUID.test(companyId)) throw TypeError('Canonical company UUID required');
  // The scope CTE takes the tenant pin from the transaction. A missing or different pin yields a
  // NULL or mismatched companyId, which fails closed below. The LEFT JOIN returns one row
  // even when nothing is awaiting an answer, so an empty result is verified, not assumed.
  const result = await client.query(`WITH scope AS (
    SELECT nullif(current_setting('app.company_id',true),'')::uuid AS company_id
  )
  SELECT scope.company_id AS "companyId", count(q.id)::text AS count
    FROM scope LEFT JOIN public.estimates q
      ON q.company_id=$1 AND q.company_id=scope.company_id
     AND q.status='sent'
     AND q.sent_at IS NOT NULL AND q.sent_at<=now()-make_interval(days=>${QUOTE_FOLLOW_UP_AGE_DAYS})
     AND q.expires_at IS NOT NULL AND q.expires_at>now()
   GROUP BY scope.company_id`, [companyId]);
  if (!Array.isArray(result.rows) || result.rows.length !== 1) throw Error('Invalid outstanding quote summary');
  const [row] = result.rows;
  if (row.companyId !== companyId) throw Error('Outstanding quote tenant scope mismatch');
  const count = safeCount(row.count);
  return Object.freeze({ count });
}
