<?php
declare(strict_types=1);
namespace App\Extensions\TitanPeople\System\Integrations;
final class PeopleIntegrationRegistry { public function __construct(private readonly object $container){} public function available(string $port):bool { return method_exists($this->container,'bound') && $this->container->bound($port); } public function resolve(string $port):?object { return $this->available($port) && method_exists($this->container,'make') ? $this->container->make($port) : null; } }
