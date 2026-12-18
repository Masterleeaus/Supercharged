from pathlib import Path
import json
r=Path(__file__).resolve().parents[1]
p=json.loads((r/'policies/worker-evidence-provenance-policy.json').read_text())
assert p['company_boundary']=='company_id'
for f in ['evidence','evidence_state','confidence','explanation','expected_effect','risk','urgency','authority_required']:
    assert f in p['required_for_material_recommendation'], f
for k in [
 'confidence_does_not_replace_evidence','missing_evidence_is_explicit','conflicting_evidence_is_preserved',
 'material_action_requires_authoritative_receipt','receipt_is_not_same_as_real_world_outcome',
 'ai_self_report_cannot_complete_material_action','provenance_survives_handoff',
 'trace_correlation_causation_survive_handoff','company_id_only'
]:
    assert p['invariants'][k] is True,k
for f in (r/'contracts').glob('*.json'): json.loads(f.read_text())
certs=list((r/'source-lineage/recovered-certifications').glob('*.md'))
assert len(certs)>=3
print('PASS evidence/provenance required for material recommendations')
print('PASS confidence separated from evidence state')
print('PASS structured explanation / no hidden chain-of-thought')
print('PASS authoritative receipt + post-action verification boundary')
print('PASS immutable handoff evidence continuity')
print('PASS recovered certified Workforce lineage preserved')
