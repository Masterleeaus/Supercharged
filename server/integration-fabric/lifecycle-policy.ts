// Offline transition advice only. Evidence references are not evidence verification.
export type FabricStage = "DISCOVERED" | "PREPARED" | "IMPLEMENTED" | "CONNECTED" | "VERIFIED" | "ACTIVATED";
export type TransitionAdvice = { disposition: "candidate" | "blocked" | "delegate"; reason: string; activationAllowed: false };
const stages: readonly FabricStage[] = ["DISCOVERED", "PREPARED", "IMPLEMENTED", "CONNECTED", "VERIFIED", "ACTIVATED"];
const digest = /^[a-f0-9]{64}$/;
function token(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
}
/** Classify a proposed transition for the existing lifecycle owner; never persist or authorize it. */
export function adviseLifecycleTransition(from: unknown, to: unknown, subjectScope: unknown, evidenceScope: unknown, artifactDigest: unknown, evidenceDigest: unknown, evidenceRef: unknown): TransitionAdvice {
  const result = (disposition: TransitionAdvice["disposition"], reason: string): TransitionAdvice => ({disposition, reason, activationAllowed:false});
  if (!token(subjectScope) || !token(evidenceScope) || subjectScope !== evidenceScope) return result("blocked","scope.mismatch");
  if (typeof artifactDigest !== "string" || typeof evidenceDigest !== "string" || !digest.test(artifactDigest) || artifactDigest !== evidenceDigest || !token(evidenceRef)) return result("blocked","evidence.binding");
  const current = stages.findIndex(stage => stage === from);
  const target = stages.findIndex(stage => stage === to);
  if (current < 0 || target < 0) return result("blocked","stage.invalid");
  if (target < current) return result("delegate","recovery.owner-required");
  if (target !== current + 1) return result("blocked","stage.sequence");
  if (to === "ACTIVATED") return result("delegate","activation.owner-required");
  return result("candidate","evidence.review-required");
}
