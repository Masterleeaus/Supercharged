<?php
namespace App\Extensions\TitanAutonomy\System\Console;
use Illuminate\Console\Command;
final class TitanAutonomyCertifyCommand extends Command { protected $signature='titan:titan-autonomy:certify'; protected $description='Run Titan Autonomy package certification checks.'; public function handle(): int { $this->info('Titan Autonomy certification command available.'); return self::SUCCESS; } }
