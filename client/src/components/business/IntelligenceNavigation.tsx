import { Bot, Workflow, Users } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AuthStorage } from "@/lib/auth-storage";
import { TeamAuth } from "@/lib/team-auth";
import { intelligenceNavigation, intelligencePath } from "@/lib/intelligence-navigation";

export function IntelligenceHomeLink() {
  if (!AuthStorage.getToken() || TeamAuth.isAuthenticated() || AuthStorage.isSessionTimedOut()) return null;
  return <a className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline underline-offset-4" href={intelligencePath}>Intelligence workspace</a>;
}
export function IntelligenceNavigation({ role }: { role: string }) {
  const icons = { tasks: Workflow, assistant: Bot, teams: Users };
  return <section aria-label="Intelligence tools" className="space-y-3">
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Intelligence workspace</h1>
      <p className="text-sm text-muted-foreground">Routine automation, on-demand assistance and coordinated teams — in the same business workspace.</p>
    </div>
    <div className="grid gap-3 md:grid-cols-3">
      {intelligenceNavigation(role).map(surface => {
        const Icon = icons[surface.id];
        return <Card key={surface.id} className="flex min-w-0 flex-col gap-3 p-4">
          <div className="flex items-center gap-2"><Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden="true"/><h2 className="font-semibold">{surface.title}</h2></div>
          <p className="text-xs font-medium text-muted-foreground">{surface.level} · Product level</p>
          <p className="flex-1 text-sm text-muted-foreground">{surface.description}</p>
          {surface.id === "assistant" ? <Button asChild variant="outline"><a href="#intelligence-assistant">{surface.action}</a></Button> : <Button asChild variant="outline"><a href={surface.href}>{surface.action}</a></Button>}
        </Card>;
      })}
    </div>
    <p className="text-xs text-muted-foreground">Product levels describe capabilities, not your active subscription. Availability, permissions and approvals are checked by each existing tool. Opening this workspace does not activate anything.</p>
  </section>;
}
