<?php

declare(strict_types=1);
namespace App\Extensions\TitanPayroll\Http\Controllers\API;
use Illuminate\Http\{JsonResponse,Request};
use Illuminate\Routing\Controller;
use App\Extensions\TitanPayroll\System\Governance\PayrollCommandBusGateway;
use App\Extensions\TitanPayroll\System\Support\PayrollCompanyContext;
final class PayrollPeriodLockController extends Controller
{
    public function lock(Request $request,PayrollCommandBusGateway $gateway):JsonResponse{return $this->execute($request,$gateway,'payroll.period.lock');}
    public function unlock(Request $request,PayrollCommandBusGateway $gateway):JsonResponse{return $this->execute($request,$gateway,'payroll.period.unlock');}
    private function execute(Request $request,PayrollCommandBusGateway $gateway,string $capability):JsonResponse
    {
        PayrollCompanyContext::id($request->user());$data=$request->validate(['period_from'=>['required','date'],'period_to'=>['required','date'],'reason'=>['sometimes','string'],'idempotency_key'=>['required','string','max:128']]);return response()->json($gateway->request($capability,$data,$request->user(),'payroll_api','human'));
    }
}
