<?php
namespace App\Extensions\TitanPayroll\System\Support;
final class PayrollScope { public static function tenant(object $query, object $user): object { return $query->where('tenant_company_id', PayrollCompanyContext::id($user)); } }
