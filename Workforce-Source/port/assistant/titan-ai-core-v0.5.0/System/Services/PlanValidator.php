<?php

declare(strict_types=1);

namespace App\Extensions\TitanAICore\System\Services;

use App\Extensions\TitanAICore\System\Contracts\PlanValidatorContract;
use App\Extensions\TitanAICore\System\DTO\PlanEnvelope;
use App\Extensions\TitanAICore\System\DTO\PlanStep;
use App\Extensions\TitanAICore\System\DTO\ValidationIssue;
use App\Extensions\TitanAICore\System\DTO\ValidationReport;

/**
 * Deterministic, side-effect-free validation for typed execution plans.
 *
 * This validator deliberately validates only facts present in the typed plan
 * and trusted RuntimeContext. Host-owned provider/capability readiness can be
 * supplied through routingHints (available_capabilities / available_providers)
 * or plan constraints and is then enforced fail-closed.
 */
final class PlanValidator implements PlanValidatorContract
{
    /** @var array<string,int> */
    private const RISK_RANK = [
        'LOW' => 1,
        'MEDIUM' => 2,
        'HIGH' => 3,
        'CRITICAL' => 4,
    ];

    public function validate(PlanEnvelope $plan): ValidationReport
    {
        $errors = [];
        $warnings = [];
        $suggestions = [];

        if (!$plan->runtimeContext->actor->trusted) {
            return $this->reject('UNTRUSTED_ACTOR_CONTEXT', 'Plan actor context was not derived from a trusted authenticated principal.', 'Recreate RuntimeContext from the host-authenticated principal before validation.');
        }

        if (!hash_equals($plan->runtimeContext->companyId, $plan->runtimeContext->actor->companyId)) {
            return $this->reject('COMPANY_CONTEXT_MISMATCH', 'Actor company and runtime company do not match.', 'Resolve actor and company from the same trusted principal.');
        }

        if ($plan->runtimeContext->companyId === '') {
            $errors[] = new ValidationIssue('error', 'COMPANY_CONTEXT_REQUIRED', 'A non-empty company_id is required for executable plans.');
        }
        if ($plan->planId === '') {
            $errors[] = new ValidationIssue('error', 'PLAN_ID_REQUIRED', 'Plan ID must not be empty.');
        }
        if ($plan->intent->type === '' || $plan->intent->objective === '') {
            $errors[] = new ValidationIssue('error', 'INTENT_REQUIRED', 'Execution intent type and objective are required.');
        }
        if ($plan->steps === []) {
            $errors[] = new ValidationIssue('error', 'PLAN_HAS_NO_STEPS', 'Executable plans must contain at least one step.');
        }

        $constraints = $this->constraints($plan);
        $maxSteps = $this->positiveIntConstraint($constraints, 'max_steps');
        if ($maxSteps !== null && count($plan->steps) > $maxSteps) {
            $errors[] = new ValidationIssue('error', 'MAX_STEPS_EXCEEDED', "Plan contains more than the allowed {$maxSteps} steps.");
        }

        /** @var array<string,PlanStep> $stepsById */
        $stepsById = [];
        foreach ($plan->steps as $step) {
            if (!$step instanceof PlanStep) {
                $errors[] = new ValidationIssue('error', 'INVALID_STEP_TYPE', 'Plan contains a non-PlanStep value.');
                continue;
            }
            if ($step->stepId === '') {
                $errors[] = new ValidationIssue('error', 'STEP_ID_REQUIRED', 'Every plan step requires a non-empty step ID.');
                continue;
            }
            if (isset($stepsById[$step->stepId])) {
                $errors[] = new ValidationIssue('error', 'DUPLICATE_STEP_ID', 'Step IDs must be unique.', $step->stepId);
                continue;
            }
            $stepsById[$step->stepId] = $step;
        }

        $maxTimeout = $this->positiveIntConstraint($constraints, 'max_step_timeout_seconds');
        $actorAuthority = $plan->runtimeContext->actor->authorityLevel;
        $availableCapabilities = $this->stringSet($plan->runtimeContext->routingHints['available_capabilities'] ?? null);
        $availableProviders = $this->stringSet($plan->runtimeContext->routingHints['available_providers'] ?? null);
        $requiredProviderMap = is_array($plan->runtimeContext->routingHints['capability_providers'] ?? null)
            ? $plan->runtimeContext->routingHints['capability_providers']
            : [];

        foreach ($stepsById as $stepId => $step) {
            if (trim($step->action) === '') {
                $errors[] = new ValidationIssue('error', 'ACTION_REQUIRED', 'Every plan step requires an action/capability.', $stepId);
            }
            if ($step->timeoutSeconds < 1) {
                $errors[] = new ValidationIssue('error', 'INVALID_STEP_TIMEOUT', 'Step timeout must be at least one second.', $stepId);
            }
            if ($maxTimeout !== null && $step->timeoutSeconds > $maxTimeout) {
                $errors[] = new ValidationIssue('error', 'STEP_TIMEOUT_EXCEEDS_CEILING', "Step timeout exceeds the {$maxTimeout}s plan ceiling.", $stepId);
            }
            if ($step->retryPolicy->maxAttempts < 1) {
                $errors[] = new ValidationIssue('error', 'INVALID_RETRY_POLICY', 'Retry maxAttempts must be at least 1.', $stepId);
            }
            if ($step->workforceAssignment !== null && $actorAuthority < $step->workforceAssignment->minimumAuthority) {
                $errors[] = new ValidationIssue('error', 'INSUFFICIENT_AUTHORITY', 'Actor authority is below the minimum required by the step workforce assignment.', $stepId);
            }

            $riskCeiling = strtoupper((string)($constraints['risk_ceiling'] ?? ''));
            $stepRisk = strtoupper((string)($step->riskCeiling ?? ''));
            if ($riskCeiling !== '' && $stepRisk !== '' && isset(self::RISK_RANK[$riskCeiling], self::RISK_RANK[$stepRisk]) && self::RISK_RANK[$stepRisk] > self::RISK_RANK[$riskCeiling]) {
                $errors[] = new ValidationIssue('error', 'RISK_CEILING_EXCEEDED', "Step risk {$stepRisk} exceeds plan risk ceiling {$riskCeiling}.", $stepId);
            }

            if ($availableCapabilities !== null && !isset($availableCapabilities[$step->action]) && !isset($availableCapabilities['*'])) {
                $errors[] = new ValidationIssue('error', 'CAPABILITY_UNAVAILABLE', "Capability {$step->action} is not declared available in the trusted runtime context.", $stepId);
            }
            if (isset($requiredProviderMap[$step->action]) && $availableProviders !== null) {
                $provider = (string)$requiredProviderMap[$step->action];
                if ($provider !== '' && !isset($availableProviders[$provider])) {
                    $errors[] = new ValidationIssue('error', 'PROVIDER_UNAVAILABLE', "Provider {$provider} required for {$step->action} is not available.", $stepId);
                }
            }

            foreach ($step->dependsOn as $dependency) {
                $depId = $dependency->stepId;
                if ($depId === $stepId) {
                    $errors[] = new ValidationIssue('error', 'SELF_DEPENDENCY', 'A plan step cannot depend on itself.', $stepId);
                } elseif (!isset($stepsById[$depId])) {
                    $errors[] = new ValidationIssue('error', 'MISSING_DEPENDENCY', "Dependency {$depId} does not exist in the plan.", $stepId);
                }
                if (!in_array($dependency->type, ['hard', 'soft'], true)) {
                    $errors[] = new ValidationIssue('error', 'INVALID_DEPENDENCY_TYPE', 'Dependency type must be hard or soft.', $stepId);
                }
            }

            foreach ($step->requiredInputs as $input) {
                if ($input->key === '' || $input->type === '' || $input->source === '') {
                    $errors[] = new ValidationIssue('error', 'INVALID_REQUIRED_INPUT', 'Required inputs need key, type and source.', $stepId);
                    continue;
                }
                $this->validateStepInputSource($input->source, $stepId, $stepsById, $errors);
            }

            $seenOutputs = [];
            foreach ($step->outputs as $output) {
                if ($output->key === '' || $output->type === '') {
                    $errors[] = new ValidationIssue('error', 'INVALID_OUTPUT', 'Step outputs need key and type.', $stepId);
                    continue;
                }
                if (isset($seenOutputs[$output->key])) {
                    $errors[] = new ValidationIssue('error', 'DUPLICATE_OUTPUT_KEY', "Output {$output->key} is declared more than once.", $stepId);
                }
                $seenOutputs[$output->key] = true;
            }
        }

        $cycle = $this->findCycle($stepsById);
        if ($cycle !== null) {
            $errors[] = new ValidationIssue('error', 'DAG_CYCLE_DETECTED', 'Plan dependency graph contains a cycle: '.implode(' -> ', $cycle).'.');
        }

        if ($errors !== []) {
            return new ValidationReport(false, false, $errors, $warnings, $suggestions);
        }

        return new ValidationReport(true, true, [], $warnings, $suggestions);
    }

    /** @return array<string,mixed> */
    private function constraints(PlanEnvelope $plan): array
    {
        $out = [];
        foreach ($plan->constraints as $constraint) {
            if ($constraint->key !== '') {
                $out[$constraint->key] = $constraint->value;
            }
        }
        return $out;
    }

    private function positiveIntConstraint(array $constraints, string $key): ?int
    {
        if (!array_key_exists($key, $constraints)) return null;
        $value = filter_var($constraints[$key], FILTER_VALIDATE_INT);
        return is_int($value) && $value > 0 ? $value : null;
    }

    /** @return array<string,true>|null */
    private function stringSet(mixed $value): ?array
    {
        if (!is_array($value)) return null;
        $set = [];
        foreach ($value as $item) {
            if (is_string($item) && $item !== '') $set[$item] = true;
        }
        return $set;
    }

    /** @param array<string,PlanStep> $stepsById @param array<int,ValidationIssue> $errors */
    private function validateStepInputSource(string $source, string $stepId, array $stepsById, array &$errors): void
    {
        if (!str_starts_with($source, 'step.')) return;
        $parts = explode('.', $source, 3);
        if (count($parts) !== 3 || $parts[1] === '' || $parts[2] === '') {
            $errors[] = new ValidationIssue('error', 'INVALID_STEP_INPUT_SOURCE', "Invalid step input source {$source}.", $stepId);
            return;
        }
        [, $sourceStepId, $outputKey] = $parts;
        if (!isset($stepsById[$sourceStepId])) {
            $errors[] = new ValidationIssue('error', 'INPUT_SOURCE_STEP_MISSING', "Input source step {$sourceStepId} does not exist.", $stepId);
            return;
        }
        $found = false;
        foreach ($stepsById[$sourceStepId]->outputs as $output) {
            if ($output->key === $outputKey) { $found = true; break; }
        }
        if (!$found) {
            $errors[] = new ValidationIssue('error', 'INPUT_SOURCE_OUTPUT_MISSING', "Input source output {$sourceStepId}.{$outputKey} does not exist.", $stepId);
        }
    }

    /** @param array<string,PlanStep> $stepsById @return array<int,string>|null */
    private function findCycle(array $stepsById): ?array
    {
        $state = [];
        $stack = [];
        $visit = function (string $id) use (&$visit, &$state, &$stack, $stepsById): ?array {
            $state[$id] = 1;
            $stack[] = $id;
            foreach ($stepsById[$id]->dependsOn as $dep) {
                $next = $dep->stepId;
                if (!isset($stepsById[$next])) continue;
                if (($state[$next] ?? 0) === 1) {
                    $pos = array_search($next, $stack, true);
                    $cycle = $pos === false ? [$next] : array_slice($stack, $pos);
                    $cycle[] = $next;
                    return $cycle;
                }
                if (($state[$next] ?? 0) === 0) {
                    $cycle = $visit($next);
                    if ($cycle !== null) return $cycle;
                }
            }
            array_pop($stack);
            $state[$id] = 2;
            return null;
        };
        foreach (array_keys($stepsById) as $id) {
            if (($state[$id] ?? 0) === 0) {
                $cycle = $visit($id);
                if ($cycle !== null) return $cycle;
            }
        }
        return null;
    }

    private function reject(string $code, string $message, string $suggestion): ValidationReport
    {
        return new ValidationReport(
            valid: false,
            executable: false,
            errors: [new ValidationIssue('error', $code, $message)],
            warnings: [],
            suggestions: [new ValidationIssue('suggestion', 'REBUILD_TRUSTED_CONTEXT', $suggestion)],
        );
    }
}
