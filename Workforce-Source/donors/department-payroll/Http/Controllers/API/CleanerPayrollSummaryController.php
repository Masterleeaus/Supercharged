<?php

namespace App\Extensions\TitanPayroll\Http\Controllers\API;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use App\Extensions\TitanPayroll\Services\Analytics\CleanerPayrollSummaryService;

class CleanerPayrollSummaryController
{
    public function __invoke(Request $request, CleanerPayrollSummaryService $service): JsonResponse
    {
        $runs = $request->input('runs', []);

        return response()->json([
            'data' => $service->summarize(is_array($runs) ? $runs : []),
        ]);
    }
}
