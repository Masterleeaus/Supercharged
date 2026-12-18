# Titan Worker Evidence & Provenance — Step 45

## Library-first convergence

This step reuses the existing AI Workforce production lineage rather than replacing it.

Recovered certified behavior already includes:
- evidence references carried through immutable handoffs;
- Assurance consuming structured evidence and preserving missing-evidence state;
- Command Bus execution requiring authoritative receipts;
- post-action verification beyond a successful receipt;
- append-only journey records carrying evidence, decision, execution and outcome refs;
- trace/correlation/causation continuity;
- no hidden chain-of-thought persistence.

Step 45 standardizes those behaviors into every worker-facing material recommendation and action envelope.

## Material recommendation contract

A material recommendation must carry:
- stable worker actor identity;
- `company_id`;
- subject;
- observation;
- significance;
- source evidence;
- evidence state;
- bounded confidence;
- structured explanation;
- recommended actions;
- expected effect;
- risk;
- urgency;
- authority required;
- source provider and revision;
- timestamps;
- trace and correlation.

Confidence never substitutes for evidence. `insufficient`, `conflicted`, `stale` and `unknown` are first-class evidence states.

## Explanation boundary

The explanation is structured rationale suitable for audit:
- what was observed;
- why it matters;
- which evidence supports it;
- assumptions/limitations;
- why a recommendation follows.

Private chain-of-thought, hidden reasoning, scratchpads and internal monologue are not stored.

## Expected effect vs outcome

`expected_effect` is explicitly predictive/prospective.

It cannot be converted into an actual outcome simply because:
- AI says it worked;
- Command Bus returned success;
- a task reached `COMPLETED`.

Where the capability requires it, authoritative post-action verification must confirm the real domain state.

## Material action completion

A material action requires:
1. evidence and evidence state;
2. authority requirement;
3. approval/autonomy references as applicable;
4. exact idempotency key;
5. authoritative execution receipt;
6. post-action verification when required by capability contract.

Missing/uncertain receipt forces recovery rather than blind replay.

## Handoffs

Evidence and provenance survive worker-to-worker and cross-extension handoffs by reference.

The receiving worker gets:
- evidence refs;
- decision refs;
- execution refs;
- outcome refs;
- trace/correlation/causation.

Handoff packets are immutable.

## DecisionPacket compatibility

The standardized Worker DecisionPacket retains the shared Titan fields:
`packet_id`, `company_id`, `domain`, `subject`, `observation`, `significance`, `evidence`, `evidence_state`, `explanation`, `recommended_actions`, `expected_effect`, `risk`, `urgency`, `authority_required`, `source_provider`, `source_revision`, `generated_at`, `expires_at`.

This is a projection language, not a new business authority provider.
