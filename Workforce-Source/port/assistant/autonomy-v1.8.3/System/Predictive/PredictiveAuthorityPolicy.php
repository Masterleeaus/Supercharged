<?php

declare(strict_types=1);

namespace App\Extensions\TitanAutonomy\System\Predictive;

use App\Extensions\TitanAutonomy\System\Enums\AutonomyLevel;

final class PredictiveAuthorityPolicy
{
    /** @param array<string,mixed> $context */
    public function evaluate(AutonomyLevel $level, string $risk, array $context, array $policy): array
    {
        if ($level !== AutonomyLevel::Predictive) {
            return ['allowed' => true, 'reason' => 'NOT_PREDICTIVE'];
        }

        $predictive = (array)($policy['predictive'] ?? []);
        if (!(bool)($predictive['enabled'] ?? false)) return ['allowed'=>false,'reason'=>'PREDICTIVE_DISABLED'];

        $confidence = (float)($context['prediction_confidence'] ?? 0.0);
        $minimums = (array)($predictive['minimum_confidence_by_risk'] ?? []);
        $minimum = (float)($minimums[$risk] ?? ($predictive['minimum_confidence'] ?? 1.0));
        if ($confidence < $minimum) return ['allowed'=>false,'reason'=>'PREDICTION_CONFIDENCE_TOO_LOW','minimum'=>$minimum];

        $horizon = max(0, (int)($context['prediction_horizon_minutes'] ?? 0));
        $horizons = (array)($predictive['maximum_horizon_minutes_by_risk'] ?? []);
        $maximumHorizon = max(0, (int)($horizons[$risk] ?? 0));
        if ($maximumHorizon === 0 || $horizon > $maximumHorizon) return ['allowed'=>false,'reason'=>'PREDICTION_HORIZON_OUT_OF_SCOPE'];

        if ((bool)($predictive['prediction_provenance_required'] ?? true) && empty($context['prediction_provenance'])) {
            return ['allowed'=>false,'reason'=>'PREDICTION_PROVENANCE_REQUIRED'];
        }
        if ((bool)($context['irreversible'] ?? false) && !(bool)($context['explicit_human_approval'] ?? false)) {
            return ['allowed'=>false,'reason'=>'IRREVERSIBLE_PREDICTIVE_ACTION_REQUIRES_HUMAN'];
        }
        if ((bool)($context['proactive_contact'] ?? false) && empty($context['proactive_contact_scope'])) {
            return ['allowed'=>false,'reason'=>'PROACTIVE_CONTACT_SCOPE_REQUIRED'];
        }
        if ((int)($context['financial_commitment_minor'] ?? 0) > 0 && !array_key_exists('financial_ceiling_minor', $context)) {
            return ['allowed'=>false,'reason'=>'PREDICTIVE_FINANCIAL_CEILING_REQUIRED'];
        }

        return ['allowed'=>true,'reason'=>'PREDICTIVE_POLICY_SATISFIED','minimum_confidence'=>$minimum,'maximum_horizon_minutes'=>$maximumHorizon];
    }
}
