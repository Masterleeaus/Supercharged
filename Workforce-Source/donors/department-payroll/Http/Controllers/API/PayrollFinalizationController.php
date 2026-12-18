<?php

declare(strict_types=1);
namespace App\Extensions\TitanPayroll\Http\Controllers\API;
use Illuminate\Http\{JsonResponse,Request};
use Illuminate\Routing\Controller;
use App\Extensions\TitanPayroll\Contracts\Services\PayrollRunGuardServiceContract;
use App\Extensions\TitanPayroll\System\Governance\PayrollCommandBusGateway;
use App\Extensions\TitanPayroll\System\Support\PayrollCompanyContext;
final class PayrollFinalizationController extends Controller
{
    public function inspect(Request $request,PayrollRunGuardServiceContract $guard):JsonResponse{$tenant=PayrollCompanyContext::id($request->user());return response()->json($guard->inspect($request->except(['company_id','tenant_company_id'])+['tenant_company_id'=>$tenant])->toArray());}
    public function finalize(string $run,Request $request,PayrollRunGuardServiceContract $guard,PayrollCommandBusGateway $gateway):JsonResponse
    {
        $tenant=PayrollCompanyContext::id($request->user());$result=$guard->assertCanFinalize($run,['tenant_company_id'=>$tenant]);if(!$result->allowed)return response()->json($result->toArray(),422);$idem=(string)($request->header('Idempotency-Key')?:$request->input('idempotency_key',''));if($idem==='')abort(422,'Idempotency-Key is required.');return response()->json($gateway->request('payroll.run.finalize',['run_id'=>(int)$run,'idempotency_key'=>$idem],$request->user(),'payroll_api','human'));
    }
}
