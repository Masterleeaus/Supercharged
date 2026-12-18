# Pass 10 — Titan Assurance / Shield Integration

## Result
Titan Command Bus now consumes authoritative Assurance/Shield evidence as an independent gate between Risk and Governance.

## Guarantees
- no local substitute assurance engine or Shield policy evaluator;
- Assurance unavailable fails closed when required;
- Assurance denial never reaches Governance or a domain adapter;
- allowed Assurance decisions require a durable reference and assurance level;
- accepted Assurance evidence is passed into Governance alongside Risk evidence;
- receipts persist assurance reference, level, and evidence references separately from Risk and Governance;
- command outcome Signals carry Assurance evidence references;
- readiness exposes Assurance dependency state;
- default Assurance adapter remains unavailable until the real host binds Titan Assurance/Shield.

## Runtime order
`Risk -> Assurance/Shield -> Governance -> domain adapter -> receipt -> Signal`

## Deliberate boundary
The Command Bus does not infer assurance from payloads and does not implement Shield logic. The host bridge must return an authoritative current decision. Shield findings may be represented as evidence references carried by the Assurance decision, but Command Bus never fabricates them.
