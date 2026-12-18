<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime\Services;

use App\Domains\Engine\Enums\EngineEnum;
use App\Domains\Entity\Enums\EntityEnum;
use App\Extensions\AIAgent\System\Runtime\Contracts\RuntimeRequest;
use App\Extensions\AIAgent\System\Runtime\RuntimeProfile;
use InvalidArgumentException;

final class RuntimeProfileResolver
{
    public function resolve(RuntimeRequest $request): RuntimeProfile
    {
        $data = (array) ($request->metadata['runtime_profile'] ?? []);
        $identityProfileId = trim((string) $request->identity->runtimeProfileId);
        $declaredProfileId = trim((string) ($data['id'] ?? ''));
        if ($identityProfileId === '' || $declaredProfileId === '') {
            throw new InvalidArgumentException('Titan Agent Runtime requires a governed Workforce runtime profile payload.');
        }
        if (! hash_equals($identityProfileId, $declaredProfileId)) {
            throw new InvalidArgumentException('Titan Agent Runtime profile payload does not match Workforce runtime_profile_id.');
        }
        $profileId = $identityProfileId;
        $engine = $this->engine($data['engine'] ?? null);
        $model = $this->model($data['model'] ?? null);
        if ($model !== null && $engine !== null && $model->engine() !== $engine) {
            throw new InvalidArgumentException('Titan Agent Runtime profile model/engine mismatch.');
        }

        $persona = $this->nullableString($data['persona'] ?? null);
        $systemPrompt = trim((string) ($data['system_prompt'] ?? ''));
        if ($systemPrompt === '') {
            $systemPrompt = 'You are a Titan Agent Runtime intelligence worker. Reason about the assigned Workforce task, stay within the supplied company/task context, never claim that a business action occurred unless an authoritative result is supplied, and return only proposals or conversational output.';
        }

        $historyTurns = (int) ($data['history_turns'] ?? 12);
        $historyTurns = max(0, min(50, $historyTurns));

        return new RuntimeProfile(
            id: $profileId,
            systemPrompt: $systemPrompt,
            persona: $persona,
            fingerprint: $this->nullableString($data['profile_fingerprint'] ?? null),
            engine: $engine,
            model: $model,
            webSearch: (bool) ($data['web_search'] ?? false),
            memoryEnabled: (bool) ($data['memory_enabled'] ?? true),
            includeUserMemory: (bool) ($data['include_user_memory'] ?? false),
            historyTurns: $historyTurns,
            providerPolicy: (array) ($data['provider_policy'] ?? []),
            modelPolicy: (array) ($data['model_policy'] ?? []),
            memoryPolicy: (array) ($data['memory_policy'] ?? []),
            channelBehavior: (array) ($data['channel_behavior'] ?? []),
            informationalTools: array_values(array_map('strval', (array) ($data['informational_tools'] ?? []))),
            reasoningConfig: (array) ($data['reasoning_config'] ?? []),
        );
    }

    private function engine(mixed $value): ?EngineEnum
    {
        $value = $this->nullableString($value);
        if ($value === null) {
            return null;
        }
        $engine = EngineEnum::tryFrom($value);
        if ($engine === null) {
            throw new InvalidArgumentException('Unknown Titan Agent Runtime engine: ' . $value);
        }
        return $engine;
    }

    private function model(mixed $value): ?EntityEnum
    {
        $value = $this->nullableString($value);
        if ($value === null) {
            return null;
        }
        $model = EntityEnum::tryFrom($value);
        if ($model === null) {
            throw new InvalidArgumentException('Unknown Titan Agent Runtime model: ' . $value);
        }
        return $model;
    }

    private function nullableString(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }
        $value = trim((string) $value);
        return $value === '' ? null : $value;
    }
}
