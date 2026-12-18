<?php

declare(strict_types=1);

$root = dirname(__DIR__);
$provider = (string) file_get_contents($root.'/System/TitanAIWorkforceServiceProvider.php');

function expect4c(bool $condition, string $message): void {
    if (! $condition) throw new RuntimeException($message);
}

expect4c(str_contains($provider, 'use App\\Extensions\\TitanAIWorkforce\\System\\Zero\\Context\\Contracts\\ZeroBusinessContextGatewayContract;'), 'Pass 4 gateway contract must be imported by Workforce service provider.');
expect4c(str_contains($provider, 'use App\\Extensions\\TitanAIWorkforce\\System\\Zero\\Context\\Contracts\\ZeroBusinessContextReaderContract;'), 'Pass 4 reader contract must be imported by Workforce service provider.');
expect4c(str_contains($provider, 'ZeroWorkforceBusinessContextReader::class'), 'Pass 4 Workforce reader adapter must be container-bound.');
expect4c(str_contains($provider, 'ZeroBusinessContextGateway::class'), 'Pass 4 Zero business-context gateway must be container-bound.');
expect4c(str_contains($provider, "'titan.zero.business-context'"), 'Pass 4 stable titan.zero.business-context alias is missing.');
expect4c(str_contains($provider, "'titan.zero.business-context-reader'"), 'Pass 4 stable context-reader alias is missing.');

echo "PASS: Zero business-context Pass 4 container bindings and stable aliases.\n";
