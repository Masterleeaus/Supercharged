import { CheckCircle2, Circle } from "lucide-react";
import { setupProgress } from "@/lib/setup-presentation";

export function BusinessSetupProgress({ serviceReady, calendarReady }: { serviceReady: boolean; calendarReady: boolean }) {
  const progress = setupProgress(serviceReady, calendarReady);
  return <div className="space-y-2">
    <p className="text-xs text-muted-foreground">{progress.saved} of 2 essential setup steps saved</p>
    <ol aria-label="Business setup progress" className="grid gap-2 sm:grid-cols-3">
      {progress.steps.map((step, index) => <li key={step.id} aria-current={progress.step === step.id ? "step" : undefined}
        className={"flex min-w-0 items-center gap-2 rounded-md border p-2 text-sm " + (progress.step === step.id ? "border-primary bg-primary/5 font-medium" : "")}>
        {step.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden="true"/> : <Circle className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true"/>}
        <span><span className="sr-only">Step {index + 1}: </span>{step.label}<span className="block text-xs text-muted-foreground">{step.done ? "Saved" : progress.step === step.id ? "Current step" : "Not required yet"}</span></span>
      </li>)}
    </ol>
  </div>;
}
