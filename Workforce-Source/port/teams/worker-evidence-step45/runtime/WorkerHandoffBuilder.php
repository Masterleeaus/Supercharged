<?php
namespace Titan\WorkerEvidence;

final class WorkerHandoffBuilder
{
    public function build(array $from,array $to,array $recommendation,array $executionRefs=[],array $outcomeRefs=[]): array
    {
        if(($from['company_id']??null)!==($to['company_id']??null)) throw new \RuntimeException('cross-company-handoff-forbidden');
        if(($recommendation['company_id']??null)!==($from['company_id']??null)) throw new \RuntimeException('handoff-company-mismatch');

        $evidenceRefs=[];
        foreach($recommendation['evidence']??[] as $e) {
            if(is_array($e) && isset($e['evidence_id'])) $evidenceRefs[]=$e['evidence_id'];
            elseif(is_string($e)) $evidenceRefs[]=$e;
        }

        $key=$from['actor_id'].'|'.$to['actor_id'].'|'.($recommendation['packet_id']??'').'|'.($recommendation['correlation_id']??'');
        return [
            'handoff_id'=>'wh_'.substr(hash('sha256',$key),0,32),
            'company_id'=>$from['company_id'],
            'from_worker_actor_id'=>$from['actor_id'],
            'to_worker_actor_id'=>$to['actor_id'],
            'subject'=>$recommendation['subject']??[],
            'evidence_refs'=>$evidenceRefs,
            'decision_refs'=>[$recommendation['packet_id']??null],
            'execution_refs'=>$executionRefs,
            'outcome_refs'=>$outcomeRefs,
            'trace_id'=>$recommendation['trace_id']??'',
            'correlation_id'=>$recommendation['correlation_id']??'',
            'causation_id'=>$recommendation['causation_id']??null,
            'created_at'=>gmdate('c'),
            'immutable'=>true
        ];
    }
}
