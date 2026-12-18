<?php

declare(strict_types=1);

namespace App\Extensions\Chatbot\System\ValueObjects;

use InvalidArgumentException;

final readonly class ChatbotSurfaceProfile
{
    public function __construct(
        public int $companyId,
        public int $chatbotId,
        public string $id,
        public string $product,
        public string $audience,
        public string $workforceRoute,
        public bool $primaryUi = true,
    ) {
        if ($companyId < 1 || $chatbotId < 1) throw new InvalidArgumentException('Chatbot surface profile requires company and chatbot identity.');
        if (trim($id) === '' || trim($product) === '' || trim($audience) === '' || trim($workforceRoute) === '') {
            throw new InvalidArgumentException('Chatbot surface profile is incomplete.');
        }
    }

    /** @return array<string,int|string|bool|null> */
    public function toArray(): array
    {
        return [
            'company_id' => $this->companyId,
            'chatbot_id' => $this->chatbotId,
            'surface_profile_id' => $this->id,
            'product' => $this->product,
            'audience' => $this->audience,
            'workforce_route' => $this->workforceRoute,
            'primary_ui' => $this->primaryUi,
            // UI profiles guide routing only. Workforce selects the employee runtime profile.
            'runtime_profile_id' => null,
            'runtime_profile_binding' => 'workforce-selected',
            'execution_authority' => 'none',
        ];
    }
}
