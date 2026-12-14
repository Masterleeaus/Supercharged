// Host adaptation of Decision Engine Step 21 (MIT), pinned 14a0470b9fbc480236eddd46c1aacaa854d74fd4.
// Original implementation: engines/21-best-action-engine/runtime/bestActionEngine.ts.
// Recommendations have no authority. The host must independently validate policy and execution.
export interface DecisionScope {
  readonly companyId: string;
  readonly subjectId: string;
  readonly revision: string;
}
export interface RankedCandidate {
  readonly optionId: string;
  readonly eligibility: 'eligible' | 'blocked' | 'unknown';
  readonly score: number;
  readonly confidence: number;
  readonly coverage: number;
}
export interface RankingProjection extends DecisionScope {
  readonly observedAt: number;
  readonly expiresAt: number;
  readonly candidates: readonly RankedCandidate[];
}
export interface DecisionThresholds {
  readonly confidence: number;
  readonly coverage: number;
  readonly margin: number;
}
type Reason = 'invalid_ranking' | 'stale_ranking' | 'scope_mismatch' | 'no_eligible_option' | 'insufficient_confidence' | 'insufficient_coverage' | 'insufficient_margin';
export type BestAction = Readonly<{ status: 'recommend' | 'abstain'; optionId: string | null; reasons: readonly Reason[]; authorityEffect: 'none' }>;
const id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const unit = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const instant = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
function result(optionId: string | null, reasons: Reason[]): BestAction {
  return Object.freeze({ status: optionId === null ? 'abstain' : 'recommend', optionId, reasons: Object.freeze(reasons), authorityEffect: 'none' });
}
function validScope(s: DecisionScope): boolean {
  return !!s && id(s.companyId) && id(s.subjectId) && id(s.revision);
}
/** Accept only trusted server-projected, bounded rankings; no user-defined thresholds or authority. */
export function chooseBestAction(scope: DecisionScope, ranking: RankingProjection, thresholds: DecisionThresholds, now: number): BestAction {
  if (!validScope(scope) || !validScope(ranking) || !thresholds || !unit(thresholds.confidence) || !unit(thresholds.coverage) || !unit(thresholds.margin) || thresholds.margin <= 0 || !instant(now)) return result(null, ['invalid_ranking']);
  if (scope.companyId !== ranking.companyId || scope.subjectId !== ranking.subjectId || scope.revision !== ranking.revision) return result(null, ['scope_mismatch']);
  if (!instant(ranking.observedAt) || !instant(ranking.expiresAt) || ranking.expiresAt <= ranking.observedAt || ranking.observedAt > now || ranking.expiresAt <= now || now - ranking.observedAt > 300_000) return result(null, ['stale_ranking']);
  if (!Array.isArray(ranking.candidates) || ranking.candidates.length > 100) return result(null, ['invalid_ranking']);
  const seen = new Set<string>();
  const eligible: RankedCandidate[] = [];
  for (const c of ranking.candidates) {
    if (!c || !id(c.optionId) || seen.has(c.optionId) || !['eligible', 'blocked', 'unknown'].includes(c.eligibility) || !unit(c.score) || !unit(c.confidence) || !unit(c.coverage)) return result(null, ['invalid_ranking']);
    seen.add(c.optionId);
    if (c.eligibility === 'eligible') eligible.push(c);
  }
  eligible.sort((a, b) => b.score - a.score || (a.optionId < b.optionId ? -1 : a.optionId > b.optionId ? 1 : 0));
  const leader = eligible[0];
  if (!leader) return result(null, ['no_eligible_option']);
  const reasons: Reason[] = [];
  if (leader.confidence < thresholds.confidence) reasons.push('insufficient_confidence');
  if (leader.coverage < thresholds.coverage) reasons.push('insufficient_coverage');
  if (eligible.length > 1 && leader.score - eligible[1].score < thresholds.margin) reasons.push('insufficient_margin');
  return reasons.length ? result(null, reasons) : result(leader.optionId, []);
}
