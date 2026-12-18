<?php
declare(strict_types=1);
namespace App\Extensions\TitanPeople\System\Signals;
final class PeopleEvent { public function __construct(public readonly int $tenantCompanyId,public readonly string $type,public readonly string $subjectPublicId,public readonly array $facts,public readonly string $eventId){} }
