<?php
namespace Titan\WorkerEvidence;

final class ExpectedEffectGuard
{
    public function normalize(array $expectedEffect): array
    {
        $expectedEffect['effect_state']='expected_not_observed';
        $expectedEffect['is_actual_outcome']=false;
        return $expectedEffect;
    }

    public function verifiedOutcome(array $expectedEffect,array $verification): array
    {
        if(($verification['verification_state']??null)!=='verified_success') {
            throw new \RuntimeException('verified-outcome-requires-success-verification');
        }
        return [
            'expected_effect'=>$this->normalize($expectedEffect),
            'actual_outcome_state'=>'verified',
            'verification_id'=>$verification['verification_id']??null,
            'authoritative_state_ref'=>$verification['authoritative_state_ref']??null
        ];
    }
}
