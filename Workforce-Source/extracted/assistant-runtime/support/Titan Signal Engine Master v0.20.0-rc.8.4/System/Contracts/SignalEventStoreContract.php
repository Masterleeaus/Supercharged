<?php

declare(strict_types=1);

namespace App\Extensions\TitanSignalEngine\System\Contracts;

use App\Extensions\TitanSignalEngine\System\Data\SignalEnvelope;
use App\Extensions\TitanSignalEngine\System\Models\SignalEvent;

interface SignalEventStoreContract
{
    /** @return array{event:SignalEvent,duplicate:bool,original_event_id:?string} */
    public function append(SignalEnvelope $signal): array;

    public function find(string $eventId, ?int $companyId, string $scope): ?SignalEvent;

    /** @return list<SignalEvent> */
    public function byTrace(string $traceId, ?int $companyId, string $scope, int $limit): array;

    public function countByTrace(string $traceId, ?int $companyId, string $scope): int;

    /** @return list<SignalEvent> */
    public function byCorrelation(string $correlationId, ?int $companyId, string $scope, int $limit): array;

    public function countByCorrelation(string $correlationId, ?int $companyId, string $scope): int;

    /** @return list<SignalEvent> */
    public function byCausation(string $causationId, ?int $companyId, string $scope, int $limit): array;

    /** @return list<SignalEvent> */
    public function byRootCausation(string $rootCausationId, ?int $companyId, string $scope, int $limit): array;

    public function causalParentId(string $childEventId, ?int $companyId, string $scope): ?string;

    /** @return list<string> */
    public function causalChildIds(string $parentEventId, ?int $companyId, string $scope, int $limit): array;

    /** @return list<array{parent_event_id:string,child_event_id:string}> */
    public function causalEdgesByTrace(string $traceId, ?int $companyId, string $scope, int $limit): array;

    /** @return list<array{parent_event_id:string,child_event_id:string}> */
    public function causalEdgesByCorrelation(string $correlationId, ?int $companyId, string $scope, int $limit): array;
}
