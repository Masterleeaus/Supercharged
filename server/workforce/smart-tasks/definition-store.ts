/**
 * Versioned Smart Task definitions (#613). Caller supplies a verified actor and a
 * tenant-pinned restricted SqlExecutor. Historical definitions are never executable
 * authority: only the current head's state can authorize a subsequent runner check.
 * No transaction is opened here; each write is a single atomic SQL statement.
 */
import type { SqlExecutor } from '../runtime/pg-store.ts';
import { validateSmartTask } from './validate.ts';
import { canMoveTask } from './lifecycle.ts';
import { TASK_STATES, type TaskState, type SmartTaskDefinition } from './types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const VERSION = /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/;
const ACTOR = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;
const HEAD = 'company_id,task_id,current_version,owner_user_id,state,revision';
export interface DefinitionHead {
  companyId: string;
  taskId: string;
  currentVersion: string;
  ownerUserId: string;
  state: TaskState;
  revision: number;
}
function tenant(companyId: string): string {
  if (typeof companyId !== 'string' || !UUID.test(companyId)) throw new TypeError('canonical company UUID required');
  return companyId;
}
function taskId(id: string): string {
  if (typeof id !== 'string' || id.length > 60 || !ID.test(id)) throw new TypeError('invalid task id');
  return id;
}
function version(value: string): string {
  if (typeof value !== 'string' || !VERSION.test(value)) throw new TypeError('invalid canonical version');
  return value;
}
function actor(value: string): string {
  if (typeof value !== 'string' || !ACTOR.test(value)) throw new TypeError('verified actor required');
  return value;
}
function revision(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value >= 2147483647) throw new TypeError('invalid expected revision');
  return value;
}
function newer(next: string, previous: string): boolean {
  const a = version(next).split('.').map(Number), b = version(previous).split('.').map(Number);
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}
function snapshot(input: unknown): SmartTaskDefinition {
  if (!validateSmartTask(input).ok) throw new TypeError('invalid Smart Task definition');
  if (['companyId', 'ownerUserId', 'state', 'templateId'].some(k => Object.hasOwn(input as object, k))) {
    throw new TypeError('definition cannot supply tenant, owner or lifecycle authority');
  }
  const json = JSON.stringify(input);
  if (json.length > 65536) throw new TypeError('definition exceeds storage limit');
  const copy = JSON.parse(json) as SmartTaskDefinition;
  if (!validateSmartTask(copy).ok) throw new TypeError('invalid serialized definition');
  taskId(copy.id); version(copy.version);
  return copy;
}
function head(row: Record<string, unknown>, companyId: string, id: string): DefinitionHead {
  if (row.company_id !== companyId || row.task_id !== id || typeof row.current_version !== 'string' ||
      typeof row.owner_user_id !== 'string' || !TASK_STATES.includes(row.state as TaskState) ||
      typeof row.revision !== 'number' || !Number.isInteger(row.revision) || row.revision < 1) {
    throw new Error('invalid persisted definition head');
  }
  return { companyId, taskId: id, currentVersion: version(row.current_version),
    ownerUserId: actor(row.owner_user_id), state: row.state as TaskState, revision: row.revision };
}
function one(rows: Record<string, unknown>[]): Record<string, unknown> | null {
  if (rows.length > 1) throw new Error('duplicate persisted definition');
  return rows[0] ?? null;
}
export function createDefinitionStore(db: SqlExecutor) {
  return {
    async create(companyId: string, ownerUserId: string, input: unknown): Promise<DefinitionHead | null> {
      tenant(companyId); actor(ownerUserId);
      const d = snapshot(input);
      if (d.version !== '1.0.0') throw new TypeError('initial version must be 1.0.0');
      const result = await db.query(
        'WITH h AS (INSERT INTO public.smart_task_heads (company_id,task_id,current_version,owner_user_id) VALUES ($1,$2,$3,$4) ON CONFLICT (company_id,task_id) DO NOTHING RETURNING ' + HEAD + '), ' +
        'v AS (INSERT INTO public.smart_task_definitions (company_id,task_id,version,definition,created_by) SELECT company_id,task_id,current_version,$5::jsonb,$4 FROM h RETURNING company_id,task_id) ' +
        'SELECT h.* FROM h JOIN v USING (company_id,task_id)',
        [companyId,d.id,d.version,ownerUserId,JSON.stringify(d)]);
      const row = one(result.rows);
      return row ? head(row,companyId,d.id) : null;
    },
    async replace(companyId: string, actorId: string, expected: DefinitionHead, input: unknown): Promise<DefinitionHead | null> {
      tenant(companyId); actor(actorId); revision(expected.revision);
      const d = snapshot(input);
      if (expected.companyId !== companyId || d.id !== expected.taskId || !newer(d.version,expected.currentVersion)) {
        throw new TypeError('replacement must be a newer version of the same tenant task');
      }
      const result = await db.query(
        'WITH h AS (UPDATE public.smart_task_heads SET current_version=$5,revision=revision+1,updated_at=now() WHERE company_id=$1 AND task_id=$2 AND revision=$3 AND current_version=$4 AND state IN (\'draft\',\'paused\') RETURNING ' + HEAD + '), ' +
        'v AS (INSERT INTO public.smart_task_definitions (company_id,task_id,version,definition,created_by) SELECT company_id,task_id,current_version,$6::jsonb,$7 FROM h RETURNING company_id,task_id) ' +
        'SELECT h.* FROM h JOIN v USING (company_id,task_id)',
        [companyId,d.id,expected.revision,expected.currentVersion,d.version,JSON.stringify(d),actorId]);
      const row = one(result.rows);
      return row ? head(row,companyId,d.id) : null;
    },
    async move(companyId: string, id: string, expectedRevision: number, to: TaskState): Promise<DefinitionHead | null> {
      tenant(companyId); taskId(id); revision(expectedRevision);
      if (!TASK_STATES.includes(to)) throw new TypeError('invalid lifecycle target');
      const from = TASK_STATES.filter(state => canMoveTask(state,to));
      const result = await db.query(
        'UPDATE public.smart_task_heads SET state=$5,revision=revision+1,updated_at=now() WHERE company_id=$1 AND task_id=$2 AND revision=$3 AND state=ANY($4::text[]) RETURNING ' + HEAD,
        [companyId,id,expectedRevision,from,to]);
      const row = one(result.rows);
      return row ? head(row,companyId,id) : null;
    },
    async current(companyId: string, id: string): Promise<{ head: DefinitionHead; definition: SmartTaskDefinition } | null> {
      tenant(companyId); taskId(id);
      const result = await db.query(
        'SELECT h.*,v.definition FROM public.smart_task_heads h JOIN public.smart_task_definitions v ON v.company_id=h.company_id AND v.task_id=h.task_id AND v.version=h.current_version WHERE h.company_id=$1 AND h.task_id=$2',
        [companyId,id]);
      const row = one(result.rows);
      if (!row) return null;
      const h = head(row,companyId,id), d = snapshot(row.definition);
      if (d.id !== id || d.version !== h.currentVersion) throw new Error('definition head mismatch');
      return { head: h, definition: d };
    },
    async historical(companyId: string, id: string, atVersion: string): Promise<SmartTaskDefinition | null> {
      tenant(companyId); taskId(id); version(atVersion);
      const result = await db.query(
        'SELECT company_id,task_id,version,definition FROM public.smart_task_definitions WHERE company_id=$1 AND task_id=$2 AND version=$3',
        [companyId,id,atVersion]);
      const row = one(result.rows);
      if (!row) return null;
      if (row.company_id !== companyId || row.task_id !== id || row.version !== atVersion) throw new Error('historical definition scope mismatch');
      const d = snapshot(row.definition);
      if (d.id !== id || d.version !== atVersion) throw new Error('historical definition identity mismatch');
      return d;
    },
  };
}
