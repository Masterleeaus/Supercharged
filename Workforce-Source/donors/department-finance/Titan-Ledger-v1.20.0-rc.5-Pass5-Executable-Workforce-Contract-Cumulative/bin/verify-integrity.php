<?php

declare(strict_types=1);

$root = dirname(__DIR__);
$errors = [];
$files = [];
$iterator = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
foreach ($iterator as $file) {
    if (! $file->isFile()) continue;
    $relative = str_replace('\\', '/', substr($file->getPathname(), strlen($root) + 1));
    $files[] = $relative;
}
sort($files, SORT_STRING);

$extension = json_decode((string) file_get_contents($root . '/extension.json'), true, 512, JSON_THROW_ON_ERROR);
$integrity = $extension['integrity'] ?? [];
$expectedIntegrity = array_values(array_filter($files, static fn (string $path): bool => ! in_array($path, ['extension.json', 'FILE-SHA256.json'], true)));
$actualIntegrity = array_keys($integrity);
sort($actualIntegrity, SORT_STRING);
if ($actualIntegrity !== $expectedIntegrity) {
    $errors[] = 'extension integrity set is not exact';
    foreach (array_diff($expectedIntegrity, $actualIntegrity) as $p) $errors[] = 'integrity missing: ' . $p;
    foreach (array_diff($actualIntegrity, $expectedIntegrity) as $p) $errors[] = 'integrity extra: ' . $p;
}
foreach ($integrity as $path => $expected) {
    $file = $root . '/' . $path;
    if (! is_file($file)) { $errors[] = 'integrity file missing: ' . $path; continue; }
    $actual = 'sha256:' . hash_file('sha256', $file);
    if (! hash_equals((string) $expected, $actual)) $errors[] = 'extension integrity mismatch: ' . $path;
}

$inventory = json_decode((string) file_get_contents($root . '/FILE-SHA256.json'), true, 512, JSON_THROW_ON_ERROR);
$expectedInventory = array_values(array_filter($files, static fn (string $path): bool => $path !== 'FILE-SHA256.json'));
$actualInventory = array_keys($inventory);
sort($actualInventory, SORT_STRING);
if ($actualInventory !== $expectedInventory) {
    $errors[] = 'FILE-SHA256 inventory set is not exact';
    foreach (array_diff($expectedInventory, $actualInventory) as $p) $errors[] = 'inventory missing: ' . $p;
    foreach (array_diff($actualInventory, $expectedInventory) as $p) $errors[] = 'inventory extra: ' . $p;
}
foreach ($inventory as $path => $expected) {
    $file = $root . '/' . $path;
    if (! is_file($file)) { $errors[] = 'inventory file missing: ' . $path; continue; }
    $actual = hash_file('sha256', $file);
    if (! hash_equals((string) $expected, $actual)) $errors[] = 'FILE-SHA256 mismatch: ' . $path;
}

if ($errors) { fwrite(STDERR, "FAIL integrity\n - " . implode("\n - ", $errors) . "\n"); exit(1); }
echo 'PASS exact integrity ' . count($inventory) . " files\n";
