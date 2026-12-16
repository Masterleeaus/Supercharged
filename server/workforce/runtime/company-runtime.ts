/**
 * One workforce runtime per business (issues 710, 474, 489).
 *
 * The runtime that server start composes serves no business, so it cannot start a model run: startDraft needs a
 * company scope, and its live check needs exactly one roster agent for the run's coordinator. This factory gives
 * each business its own runtime, composed from the same server dependencies with:
 *   - companyScope set to that business, so the model draft (paid plan only, ai-feature-access.ts) is available;
 *   - a roster reader for that business only, refreshed from the roster store on every forCompany call, holding
 *     only agents whose status is active.
 *
 * A business keeps the same runtime for the life of the process, so a composition is paid once and the run
 * engine, model provider and ledger it holds are shared by every request for that business. The interrupted-run
 * sweep is already once per process per business across all compositions (compose.ts). The cache never evicts;
 * past the cap, forCompany refuses (null) rather than replace a live runtime. Concurrent first calls share one
 * composition. The caller passes the same controls source the server runtime uses, so pauses and approvals agree.
 *
 * Business ids are normalised by the runtime's tenant guard (tryCompanyId), so 7 and '7' share one runtime.
 * forCompany returns null for a bad business id, a roster that cannot be read, a failed composition or a full
 * cache. It never falls back to the unscoped runtime.
 */
import { tryCompanyId } from '../../services/ai-runtime/company.ts';
import type { RosterReader, WorkforceRuntime } from './compose.ts';

export interface CompanyRosterSource {
  listAgents(companyId: string): Promise<readonly { agentId: string; roleId: string; status: string }[]>;
}

export interface CompanyRuntimeFactoryDeps {
  /** Composes a runtime for one business. Called at most once per business per process. */
  compose(companyScope: string, rosterStore: RosterReader): WorkforceRuntime;
  roster: CompanyRosterSource;
  /** Most businesses held at once. Default 1000. */
  maxCompanies?: number;
}

export interface CompanyRuntimeFactory {
  forCompany(companyId: unknown): Promise<WorkforceRuntime | null>;
  size(): number;
}

type Agent = { agentId: string; roleId: string };
type Entry = { agents: readonly Agent[]; runtime: Promise<WorkforceRuntime | null> };

function activeAgents(rows: unknown): Agent[] | null {
  if (!Array.isArray(rows)) return null;
  const out: Agent[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') return null;
    const { agentId, roleId, status } = row as { agentId?: unknown; roleId?: unknown; status?: unknown };
    if (typeof agentId !== 'string' || !agentId || typeof roleId !== 'string' || !roleId) return null;
    if (typeof status !== 'string') return null;
    if (status !== 'active') continue;
    out.push(Object.freeze({ agentId, roleId }));
  }
  return out;
}

export function createCompanyRuntimeFactory(deps: CompanyRuntimeFactoryDeps): CompanyRuntimeFactory {
  if (!deps || typeof deps.compose !== 'function' || typeof deps.roster?.listAgents !== 'function') {
    throw new TypeError('company runtime factory needs compose and a roster source');
  }
  const max = deps.maxCompanies ?? 1000;
  if (!Number.isSafeInteger(max) || max < 1) throw new TypeError('maxCompanies must be a positive integer');
  const entries = new Map<string, Entry>();

  return {
    async forCompany(companyId) {
      const key = tryCompanyId(companyId);
      if (key === null) return null;
      let agents: Agent[] | null;
      try {
        agents = activeAgents(await deps.roster.listAgents(key));
      } catch {
        agents = null;
      }
      if (agents === null) return null;
      let entry = entries.get(key);
      if (entry === undefined) {
        if (entries.size >= max) return null;
        const created: Entry = { agents, runtime: Promise.resolve(null) };
        // The reader serves this business only, from the latest snapshot.
        const reader: RosterReader = {
          listAgents: (id: string) => (tryCompanyId(id) === key ? created.agents : []),
        };
        created.runtime = (async () => {
          try {
            const runtime = deps.compose(key, reader);
            return runtime && runtime.companyScope === key ? runtime : null;
          } catch {
            return null;
          }
        })();
        entries.set(key, created);
        entry = created;
        const runtime = await created.runtime;
        // A failed composition is not kept, so a later call can try again.
        if (runtime === null && entries.get(key) === created) entries.delete(key);
        return runtime;
      }
      entry.agents = agents;
      return entry.runtime;
    },
    size: () => entries.size,
  };
}

let activeFactory: CompanyRuntimeFactory | null = null;

export function setActiveCompanyRuntimeFactory(factory: CompanyRuntimeFactory | null): void {
  activeFactory = factory;
}

export function getActiveCompanyRuntimeFactory(): CompanyRuntimeFactory | null {
  return activeFactory;
}
