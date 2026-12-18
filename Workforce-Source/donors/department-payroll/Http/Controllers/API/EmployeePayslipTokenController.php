<?php

declare(strict_types=1);
namespace App\Extensions\TitanPayroll\Http\Controllers\API;
use Illuminate\Http\{JsonResponse,Request};
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use App\Extensions\TitanPayroll\Contracts\Services\EmployeePayslipAccessTokenServiceContract;
use App\Extensions\TitanPayroll\System\Security\PayrollPayslipAccessPolicy;
use App\Extensions\TitanPayroll\System\Support\PayrollCompanyContext;
final class EmployeePayslipTokenController extends Controller
{
    public function issue(string $payslip,Request $request,EmployeePayslipAccessTokenServiceContract $tokens,PayrollPayslipAccessPolicy $policy):JsonResponse
    {
        $actor=$request->user();$tenant=PayrollCompanyContext::id($actor);$record=DB::table('ext_titan_payroll_payslips')->where('tenant_company_id',$tenant)->where('id',$payslip)->first();abort_if(!$record,404,'Payslip not found.');$policy->assertRecordAccess($tenant,(int)$actor->id,$record);return response()->json($tokens->issue((int)$actor->id,$payslip,['tenant_company_id'=>$tenant,'scope'=>'payslip:view']));
    }
    public function validateToken(string $payslip,Request $request,EmployeePayslipAccessTokenServiceContract $tokens):JsonResponse
    {
        $actor=$request->user();$tenant=PayrollCompanyContext::id($actor);return response()->json($tokens->validate((string)$request->input('token'),$payslip,(int)$actor->id,$tenant));
    }
}
