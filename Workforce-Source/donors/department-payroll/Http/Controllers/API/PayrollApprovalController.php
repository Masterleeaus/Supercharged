<?php

declare(strict_types=1);
namespace App\Extensions\TitanPayroll\Http\Controllers\API;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use App\Extensions\TitanPayroll\System\Governance\PayrollCommandBusGateway;
use App\Extensions\TitanPayroll\System\Support\PayrollCompanyContext;
final class PayrollApprovalController extends Controller
{
    public function __construct(private readonly PayrollCommandBusGateway $gateway){}
    public function submit(Request $request,int $run):JsonResponse{return $this->execute($request,'payroll.run.submit',$run);}
    public function approve(Request $request,int $run):JsonResponse{return $this->execute($request,'payroll.run.approve',$run);}
    public function reject(Request $request,int $run):JsonResponse{return $this->execute($request,'payroll.run.reject',$run);}
    private function execute(Request $request,string $capability,int $run):JsonResponse
    {
        PayrollCompanyContext::id($request->user());$payload=['run_id'=>$run,'idempotency_key'=>(string)($request->header('Idempotency-Key')?:$request->input('idempotency_key','')),'comment'=>$request->input('comment')];if($payload['idempotency_key']==='')abort(422,'Idempotency-Key is required.');return response()->json($this->gateway->request($capability,$payload,$request->user(),'payroll_api','human'));
    }
}
