<?php

declare(strict_types=1);

namespace App\Extensions\AIAgent\System\Console\Commands;

use App\Extensions\AIAgent\System\Triggers\ScheduleTriggerSignalDispatcher;
use Illuminate\Console\Command;

class ProcessWorkflowTriggersCommand extends Command
{
    protected $signature = 'ai-agent:process-triggers';
    protected $description = 'Compatibility command: route due legacy schedules to Titan Signal and Workforce';

    public function handle(ScheduleTriggerSignalDispatcher $dispatcher): void
    {
        $this->info('[AIAgent] Routing due legacy schedules to Titan Signal...');
        $count = $dispatcher->dispatchDue($this);
        $this->line("[AIAgent] {$count} trigger signal(s) accepted.");
    }
}
