<?php
namespace Titan\WorkerEvidence;

final class MaterialActionCompletionGuard
{
    public function canComplete(array $action,?array $receipt,?array $verification,bool $verificationRequired): array
    {
        $errors=[];
        if(!$receipt) $errors[]='authoritative-receipt-required';
        elseif(($receipt['authoritative']??false)!==true) $errors[]='receipt-not-authoritative';
        elseif(($receipt['status']??null)!=='succeeded') $errors[]='receipt-not-successful';
        elseif(($receipt['company_id']??null)!==($action['company_id']??null)) $errors[]='receipt-company-mismatch';
        elseif(($receipt['action_id']??null)!==($action['action_id']??null)) $errors[]='receipt-action-mismatch';
        elseif(($receipt['idempotency_key']??null)!==($action['idempotency_key']??null)) $errors[]='receipt-idempotency-mismatch';

        if($verificationRequired) {
            if(!$verification) $errors[]='post-action-verification-required';
            elseif(($verification['verification_state']??null)!=='verified_success') $errors[]='post-action-not-verified-success';
            elseif(($verification['action_id']??null)!==($action['action_id']??null)) $errors[]='verification-action-mismatch';
        }

        return ['allowed'=>$errors===[],'errors'=>$errors];
    }
}
