<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Runtime\Services;

use App\Extensions\AIAgent\System\Runtime\Contracts\RuntimeRequest;
use App\Extensions\AIAgent\System\Runtime\RuntimeProfile;

final class RuntimePromptBuilder
{
    public function systemPrompt(RuntimeRequest $request, RuntimeProfile $profile, string $memoryPrompt): string
    {
        $identity = $request->identity;
        $parts = [$profile->systemPrompt];
        if ($profile->persona !== null) {
            $parts[] = "## Persona\n" . $profile->persona;
        }
        if ($memoryPrompt !== '') {
            $parts[] = $memoryPrompt;
        }
        $parts[] = implode("\n", [
            '## Governed runtime context',
            'company_id: ' . $identity->companyId,
            'workforce_member_id: ' . $identity->workforceMemberId,
            'workforce_task_id: ' . $identity->workforceTaskId,
            'capability: ' . ($identity->capability ?? 'none'),
            'capability_variant: ' . ($identity->capabilityVariant ?? 'none'),
            'execution_authority: none',
            'Any tool call is only a proposal. Never state or imply that a consequential tool has executed.',
        ]);
        if ($request->responseMode === 'json') {
            $parts[] = 'Return valid JSON when the requested output can be represented as JSON.';
        }
        return implode("\n\n---\n\n", $parts);
    }

    /** @param array<int,array{role:string,content:string}> $history */
    public function toolSelectionMessage(string $systemPrompt, array $history, string $instruction): string
    {
        $transcript = array_map(static fn (array $turn): string => strtoupper($turn['role']) . ': ' . $turn['content'], $history);
        return $systemPrompt . "\n\n## Conversation\n" . implode("\n", $transcript) . "\n\nUSER: " . $instruction;
    }
}
