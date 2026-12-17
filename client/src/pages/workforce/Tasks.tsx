/**
 * Workforce tasks screen. Mounts the read-only task board and run history for the active company.
 *
 * Shown only for a native owner or administrator session (useRosterScope), the same rule as the roster.
 * The server checks native company membership again on every read. The screen has no buttons and makes no writes.
 */
import { Link } from "wouter";
import { useRosterScope } from "./Roster";
import { TaskBoard } from "./TaskBoard";
import { RunHistory } from "./RunHistory";

export default function Tasks() {
  const { valid, loading, scopeError, companyId, actorId } = useRosterScope();

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 p-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-bold">Agent tasks</h1>
        <p className="text-lg text-muted-foreground">What your agents are working on, and what each run did. Read only.</p>
        {valid && !loading && <Link href="/app/workforce/roster" className="underline underline-offset-4">Back to roster</Link>}
      </header>

      {!valid && !loading && <p role="alert">{scopeError ? "Could not verify company access." : "Select an owner or administrator company session."}</p>}
      {loading && <p role="status" className="text-lg text-muted-foreground">Loading...</p>}

      {valid && !loading && (
        <>
          <section className="space-y-3">
            <h2 className="text-2xl font-semibold">Task board</h2>
            <TaskBoard key={`${companyId}:${actorId}`} companyId={companyId} actorId={actorId} />
          </section>
          <section className="space-y-3">
            <h2 className="text-2xl font-semibold">Run history</h2>
            <RunHistory key={`${companyId}:${actorId}`} companyId={companyId} actorId={actorId} />
          </section>
        </>
      )}
    </main>
  );
}
