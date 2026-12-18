<?php

declare(strict_types=1);

$root = dirname(__DIR__);
$required = [
    'System/Zero/Context/Contracts/ZeroBusinessContextGatewayContract.php',
    'System/Zero/Context/Contracts/ZeroBusinessContextReaderContract.php',
    'System/Zero/Context/Services/ZeroBusinessContextGateway.php',
    'System/Zero/Context/Adapters/ZeroWorkforceBusinessContextReader.php',
];
foreach ($required as $relative) {
    if (! is_file($root.'/'.$relative)) {
        throw new RuntimeException('Pass 4 production file missing: '.$relative);
    }
}

require_once $root.'/System/Support/WorkforceBusinessContextSourceCatalog.php';
require_once $root.'/System/Support/WorkforceContextFederationProfiles.php';
require_once $root.'/System/Zero/Context/Contracts/ZeroBusinessContextGatewayContract.php';
require_once $root.'/System/Zero/Context/Contracts/ZeroBusinessContextReaderContract.php';
require_once $root.'/System/Zero/Context/Services/ZeroBusinessContextGateway.php';

use App\Extensions\TitanAIWorkforce\System\Support\WorkforceBusinessContextSourceCatalog;
use App\Extensions\TitanAIWorkforce\System\Support\WorkforceContextFederationProfiles;
use App\Extensions\TitanAIWorkforce\System\Zero\Context\Contracts\ZeroBusinessContextReaderContract;
use App\Extensions\TitanAIWorkforce\System\Zero\Context\Services\ZeroBusinessContextGateway;

function expect4(bool $condition, string $message): void {
    if (! $condition) throw new RuntimeException($message);
}

final class Pass4FakeContextReader implements ZeroBusinessContextReaderContract
{
    public array $reads = [];

    /** @var array<string,list<string>> */
    private array $supported = [
        'crm' => ['crm.company.search', 'crm.contact.search', 'crm.invoice.read'],
        'onboarding-pro' => ['onboarding.nexus.benchmarks', 'onboarding.nexus.competitors', 'onboarding.nexus.opportunities', 'onboarding.nexus.outcomes'],
        'titan-bookings-quotes' => ['bookings.availability.read'],
        'titan-ledger' => ['ledger.cashflow_forecast'],
        'titan-field' => ['tool:field.schedule.read'],
        'titan-people' => ['people.worker.read'],
        'titan-omnichannel' => ['omnichannel.customer-context.read'],
        'titan-reach-pro' => ['reach.pro.campaigns'],
        'titan-assets' => ['assets.customer_assets.read'],
    ];

    public function supports(string $providerKey, string $providerVersion, string $surfaceId): bool
    {
        return in_array($surfaceId, $this->supported[$providerKey] ?? [], true);
    }

    public function read(
        int $companyId,
        string $providerKey,
        string $providerVersion,
        string $surfaceId,
        array $filters = [],
        int $limit = 50,
    ): array {
        $this->reads[] = compact('companyId', 'providerKey', 'providerVersion', 'surfaceId', 'filters', 'limit');
        return [
            'company_id' => $companyId,
            'surface_id' => $surfaceId,
            'items' => [['id' => 47, 'name' => 'Mrs Smith']],
            'observed_at' => '2026-08-25T14:00:00+10:00',
            'provenance' => ['provider' => $providerKey, 'provider_version' => $providerVersion, 'test' => true],
        ];
    }
}

$reader = new Pass4FakeContextReader();
$gateway = new ZeroBusinessContextGateway(new WorkforceBusinessContextSourceCatalog(), $reader, new WorkforceContextFederationProfiles());

$surfaceIds = [
    'crm.company.search',
    'onboarding.nexus.benchmarks',
    'onboarding.nexus.competitors',
    'bookings.availability.read',
    'ledger.cashflow_forecast',
    'tool:field.schedule.read',
    'people.worker.read',
    'omnichannel.customer-context.read',
    'reach.pro.campaigns',
    'assets.customer_assets.read',
    'financial.calculate.payment.settlement.cost', // declared but intentionally not routed by this reader
];
$plan = $gateway->plan(7, 'owner:42', 'Resolve context for Zero intent', [
    'surface_ids' => $surfaceIds,
]);

expect4(($plan['schema'] ?? null) === 'titan.zero.business-context-plan.v1', 'Pass 4 plan schema mismatch.');
expect4(($plan['indexed_source_count'] ?? 0) === 352, 'Pass 4 must merge the 324 capability-derived sources with 28 profile-only routes into 352 unique sources.');
expect4(($plan['company_id'] ?? null) === 7, 'Plan must preserve company_id.');
expect4(($plan['actor_id'] ?? null) === 'owner:42', 'Plan must preserve actor identity.');
expect4(($plan['read_only'] ?? false) === true, 'Context plan must be read-only.');
expect4(($plan['authority_inherited'] ?? true) === false, 'Context plan may not inherit authority.');
expect4(($plan['execution_authority_granted'] ?? true) === false, 'Context plan may not grant execution authority.');

$byId = [];
foreach ($plan['sources'] as $source) $byId[$source['surface_id']] = $source;
expect4(($byId['onboarding.nexus.benchmarks']['domain'] ?? null) === 'nexus', 'NEXUS benchmark context must preserve the nexus domain.');
expect4(($byId['onboarding.nexus.benchmarks']['routable'] ?? false) === true, 'NEXUS benchmark context should be routable through the registered provider adapter.');
expect4(($byId['crm.company.search']['routable'] ?? false) === true, 'CRM context should be routable.');
expect4(($byId['crm.company.search']['state'] ?? null) === 'route_configured', 'Configured context routes must not be labelled live/available before a read proves runtime data availability.');
expect4(($byId['crm.company.search']['runtime_data_availability_confirmed'] ?? true) === false, 'Planning must not claim runtime data availability.');
expect4(($byId['bookings.availability.read']['routable'] ?? false) === true, 'Bookings availability context should be routable.');
expect4(($byId['ledger.cashflow_forecast']['routable'] ?? false) === true, 'Ledger finance context should be routable.');
expect4(($byId['people.worker.read']['routable'] ?? false) === true, 'People context should be routable.');
expect4(($byId['reach.pro.campaigns']['routable'] ?? false) === true, 'Profile-only Reach marketing context should be routable.');
expect4(($byId['reach.pro.campaigns']['business_domain'] ?? null) === 'growth', 'Reach marketing context should be classified into the growth business domain.');
expect4(($byId['financial.calculate.payment.settlement.cost']['routable'] ?? true) === false, 'Unwired Financial Engine surface must be visible as declared but unroutable, never invented as live.');

$result = $gateway->read(
    companyId: 7,
    actorId: 'owner:42',
    surfaceId: 'crm.company.search',
    purpose: 'Resolve Mrs Smith',
    filters: ['company_id' => 999, 'status' => 'active'],
    limit: 25,
);
expect4(($result['company_id'] ?? null) === 7, 'Read result must remain company scoped.');
expect4(($result['surface_id'] ?? null) === 'crm.company.search', 'Read result surface mismatch.');
expect4(($result['actor_id'] ?? null) === 'owner:42', 'Read result must preserve actor identity.');
expect4(($result['purpose'] ?? null) === 'Resolve Mrs Smith', 'Read result must preserve purpose.');
expect4(($result['read_only'] ?? false) === true, 'Read result must explicitly remain read-only.');
expect4(($result['authority_inherited'] ?? true) === false, 'Context read may not inherit authority.');
expect4(($result['execution_authority_granted'] ?? true) === false, 'Context read may not grant execution authority.');
expect4(count($reader->reads) === 1, 'Exactly one provider read should have occurred.');
expect4(! array_key_exists('company_id', $reader->reads[0]['filters']), 'Caller company_id must be stripped before provider read.');
expect4(($reader->reads[0]['filters']['status'] ?? null) === 'active', 'Non-identity filters should survive.');

$blocked = false;
try {
    $gateway->read(7, 'owner:42', 'financial.calculate.payment.settlement.cost', 'Payment context', []);
} catch (RuntimeException) {
    $blocked = true;
}
expect4($blocked, 'Declared but unroutable context must fail closed.');

$invalidActor = false;
try {
    $gateway->plan(7, '', 'purpose', []);
} catch (InvalidArgumentException) {
    $invalidActor = true;
}
expect4($invalidActor, 'Context gateway must require actor identity.');

$invalidCompany = false;
try {
    $gateway->plan(0, 'owner:42', 'purpose', []);
} catch (InvalidArgumentException) {
    $invalidCompany = true;
}
expect4($invalidCompany, 'Context gateway must reject missing company scope.');

echo "PASS: Zero business context Pass 4 — unified read-only domain gateway, NEXUS federation, tenant isolation, and fail-closed routing.\n";
