<?php

declare(strict_types=1);
namespace App\Extensions\TitanPayroll\Http\Controllers\API;
use Carbon\Carbon;
use Illuminate\Http\{JsonResponse,Request};
use Illuminate\Routing\Controller;
use App\Extensions\TitanPayroll\Contracts\Services\PayrollRunServiceContract;
use App\Extensions\TitanPayroll\System\Governance\PayrollCommandBusGateway;
use App\Extensions\TitanPayroll\System\Support\PayrollCompanyContext;
final class PayrollRunController extends Controller
{
    public function preview(Request $request,PayrollRunServiceContract $service):JsonResponse
    {
        $data=$request->validate(['from'=>['required','date'],'to'=>['required','date'],'user_ids'=>['nullable','array']]);$tenant=PayrollCompanyContext::id($request->user());return response()->json(['data'=>$service->preview($tenant,Carbon::parse($data['from']),Carbon::parse($data['to']),$data['user_ids']??null)]);
    }
    public function run(Request $request,PayrollCommandBusGateway $gateway):JsonResponse
    {
        $data=$request->validate(['run_id'=>['required','integer'],'requires_time_attendance'=>['sometimes','boolean'],'idempotency_key'=>['required','string','max:128']]);return response()->json($gateway->request('payroll.run.prepare',$data,$request->user(),'payroll_api','human'),202);
    }
}
