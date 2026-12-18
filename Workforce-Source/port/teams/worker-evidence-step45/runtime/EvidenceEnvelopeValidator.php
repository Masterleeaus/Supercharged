<?php
namespace Titan\WorkerEvidence;

final class EvidenceEnvelopeValidator
{
    public function validateRecommendation(array $p): array
    {
        $required=['packet_id','worker_actor_id','company_id','subject','observation','significance','evidence','evidence_state','confidence','explanation','recommended_actions','expected_effect','risk','urgency','authority_required','source_provider','source_revision','generated_at','trace_id','correlation_id'];
        $errors=[];
        foreach($required as $f) if(!array_key_exists($f,$p)) $errors[]='missing:'.$f;
        if(empty($p['evidence']??[])) $errors[]='evidence-required';
        if(($p['confidence']??-1)<0 || ($p['confidence']??2)>1) $errors[]='confidence-out-of-range';
        if(isset($p['hidden_chain_of_thought'])) $errors[]='hidden-chain-of-thought-forbidden';
        return ['valid'=>$errors===[],'errors'=>$errors];
    }

    public function validateMaterialAction(array $a): array
    {
        $required=['action_id','worker_actor_id','company_id','capability','evidence','evidence_state','explanation','expected_effect','risk','urgency','authority_required','idempotency_key','trace_id','correlation_id'];
        $errors=[];
        foreach($required as $f) if(!array_key_exists($f,$a)) $errors[]='missing:'.$f;
        if(empty($a['evidence']??[])) $errors[]='evidence-required';
        return ['valid'=>$errors===[],'errors'=>$errors];
    }
}
