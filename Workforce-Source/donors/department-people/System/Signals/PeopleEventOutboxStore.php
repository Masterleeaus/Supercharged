<?php
declare(strict_types=1);
namespace App\Extensions\TitanPeople\System\Signals;
interface PeopleEventOutboxStore { public function append(PeopleEvent $event): void; public function pending(int $tenantCompanyId,int $limit=100): array; public function markPublished(int $tenantCompanyId,string $eventId): void; }
