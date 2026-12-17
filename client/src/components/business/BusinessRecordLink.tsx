import { ArrowUpRight } from "lucide-react";
import { recordHref, type BusinessRecordKind } from "@/lib/business-record-links";
export function BusinessRecordLink({ kind, id, companyId, disabled = false }: { kind: BusinessRecordKind; id: string; companyId: string; disabled?: boolean }) {
  const href = recordHref(kind, id, companyId);
  if (!href || disabled) return null;
  // Full navigation intentionally initializes the destination in its verified company scope.
  return <a href={href} className="inline-flex min-h-11 items-center gap-1 rounded px-2 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
    Open {kind}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true"/>
  </a>;
}
