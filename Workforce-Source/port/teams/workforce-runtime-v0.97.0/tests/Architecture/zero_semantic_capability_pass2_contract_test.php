<?php

declare(strict_types=1);

$root = dirname(__DIR__, 2);
$cataloguePath = $root.'/resources/workforce/zero-semantic-capability-catalogue.json';
$registryPath = $root.'/resources/workforce/ecosystem-capability-registry.json';

$catalogue = json_decode((string) file_get_contents($cataloguePath), true, 512, JSON_THROW_ON_ERROR);
$registry = json_decode((string) file_get_contents($registryPath), true, 512, JSON_THROW_ON_ERROR);

$fail = static function (string $message): never { throw new RuntimeException($message); };

if (($catalogue['schema'] ?? null) !== 'titan.zero.semantic-capability-catalogue.v1') $fail('Semantic catalogue schema mismatch.');
if (($catalogue['source_registry_sha256'] ?? null) !== hash_file('sha256', $registryPath)) $fail('Semantic catalogue is stale relative to source registry.');
if (($catalogue['safety']['catalogue_grants_authority'] ?? true) !== false) $fail('Semantic catalogue cannot grant authority.');
if (($catalogue['safety']['unknown_parameters_are_not_invented'] ?? false) !== true) $fail('Unknown parameters must not be invented.');

$registryIds = [];
foreach (($registry['providers'] ?? []) as $provider) foreach (($provider['capabilities'] ?? []) as $capability) $registryIds[] = (string) ($capability['id'] ?? '');
$semanticIds = array_map(static fn (array $row): string => (string) ($row['id'] ?? ''), $catalogue['capabilities'] ?? []);
sort($registryIds); sort($semanticIds);
if ($registryIds !== $semanticIds) $fail('Semantic catalogue must be a one-for-one projection of canonical capability IDs.');
if (count($semanticIds) !== 1129 || count(array_unique($semanticIds)) !== 1129) $fail('Expected 1,129 unique semantic capability IDs.');

foreach ($catalogue['capabilities'] as $row) {
    if (trim((string) ($row['description'] ?? '')) === '') $fail('Every capability needs a description.');
    if (trim((string) ($row['search_document'] ?? '')) === '') $fail('Every capability needs a search document.');
    if (($row['parameters']['schema_status'] ?? null) !== 'not_declared_in_source_registry') $fail('Pass 2 may not invent parameter schemas.');
    if (($row['approval']['policy'] ?? null) !== 'unknown_until_governance_preflight') $fail('Approval policy must remain a later governance decision.');
}

echo "PASS: Pass 2 semantic catalogue contract is complete and fail-closed.\n";
