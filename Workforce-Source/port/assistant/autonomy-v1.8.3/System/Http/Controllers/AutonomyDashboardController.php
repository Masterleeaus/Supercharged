<?php

declare(strict_types=1);

namespace App\Extensions\TitanAutonomy\System\Http\Controllers;

use App\Extensions\TitanAutonomy\System\Contracts\AutonomyQueryContract;
use App\Extensions\TitanAutonomy\System\Contracts\HostContextBridgeContract;
use App\Extensions\TitanAutonomy\System\Services\AutonomyDashboardService;
use App\Extensions\TitanAutonomy\System\Services\GateReviewService;
use Illuminate\Support\Facades\View;
use Illuminate\View\View as ViewContract;

final class AutonomyDashboardController
{
    public function __construct(
        private readonly HostContextBridgeContract $context,
        private readonly AutonomyQueryContract $query,
        private readonly AutonomyDashboardService $dashboard,
        private readonly GateReviewService $gateReview,
    ) {}

    public function index(): ViewContract
    {
        $this->authorise('titan.autonomy.view');
        $companyId = $this->context->companyId();

        return view('titan-autonomy::autonomy.index', [
            'layout' => $this->layout(),
            'overview' => $this->dashboard->tenantOverview($companyId),
        ]);
    }

    public function capability(string $capability, ?string $workflowKey = ''): ViewContract
    {
        $this->authorise('titan.autonomy.view');
        $companyId = $this->context->companyId();
        $workflowKey = $workflowKey ?? '';
        $state = $this->query->capabilityState($companyId, $capability, $workflowKey);
        abort_if($state === null, 404);

        $review = $this->gateReview->review($companyId, $capability, $workflowKey);
        return view('titan-autonomy::autonomy.capability', [
            'layout' => $this->layout(),
            'state' => $state,
            'gate' => $review['gate'],
            'events' => $this->query->learningEvents($companyId, $capability, $workflowKey, 50),
            'handshakes' => $this->query->handshakes($companyId, $capability, $workflowKey, 25),
            'regressions' => $this->query->regressions($companyId, $capability, $workflowKey, 25),
        ]);
    }

    public function learning(): ViewContract
    {
        $this->authorise('titan.learning.view');
        $companyId = $this->context->companyId();

        return view('titan-autonomy::autonomy.learning', [
            'layout' => $this->layout(),
            'settings' => $this->query->learningSettings($companyId),
            'events' => $this->query->learningEvents($companyId, limit: 100),
            'preferences' => $this->query->learningPreferences($companyId, $this->context->userId()),
            'platformPolicy' => $this->query->platformPolicy() ?? [],
        ]);
    }

    private function authorise(string $permission): void
    {
        abort_unless($this->context->can($permission), 403);
    }

    private function layout(): string
    {
        $configured = (string) config('titan-autonomy.view_layout', 'panel.layout.app');
        return View::exists($configured) ? $configured : 'titan-autonomy::autonomy.layout';
    }
}
