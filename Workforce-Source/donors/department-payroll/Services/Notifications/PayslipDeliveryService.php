<?php

declare(strict_types=1);
namespace App\Extensions\TitanPayroll\Services\Notifications;
use App\Extensions\TitanPayroll\Contracts\Services\{PayslipAccessLinkServiceContract,PayslipDeliveryAuditServiceContract,PayslipDeliveryServiceContract,PayslipPreferenceServiceContract};
use App\Extensions\TitanPayroll\Support\DTOs\{PayslipDeliveryResult,PayslipDocument};
use App\Extensions\TitanPayroll\System\Contracts\PayrollCommunicationsPort;
use App\Extensions\TitanPayroll\System\Integrations\Communications\NullPayrollCommunicationsAdapter;
final class PayslipDeliveryService implements PayslipDeliveryServiceContract
{
    public function __construct(private readonly ?PayrollCommunicationsPort $communications=null,private readonly ?PayslipPreferenceServiceContract $preferences=null,private readonly ?PayslipDeliveryAuditServiceContract $audit=null,private readonly ?PayslipAccessLinkServiceContract $links=null){}
    public function deliver(PayslipDocument $document,array $employee=[],array $options=[]):PayslipDeliveryResult
    {
        $preferences=$this->preferences?->getForEmployee($document->userId)??['enabled'=>true,'channels'=>['mail']];$enabled=(bool)($options['send']??$preferences['enabled']??true);$recipient=$employee['email']??$employee['work_email']??null;$channels=(array)($options['channels']??$preferences['channels']??['mail']);$deliveryId=$this->audit?->recordAttempt($document,$employee,['channels'=>$channels]+$options);$accessUrl=$this->links?->temporaryLink($document,$employee,$options)??$document->downloadUrl;
        if(!$enabled){$result=new PayslipDeliveryResult($document->userId,'skipped',$channels,$recipient,'Payslip delivery disabled.',['delivery_id'=>$deliveryId]);$this->audit?->recordResult((string)$deliveryId,$result);return $result;}
        if(!$recipient){$result=new PayslipDeliveryResult($document->userId,'failed',$channels,null,'Missing employee email address.',['delivery_id'=>$deliveryId]);$this->audit?->recordResult((string)$deliveryId,$result);return $result;}
        $port=$this->communications??new NullPayrollCommunicationsAdapter();if(!$port->available()){$result=new PayslipDeliveryResult($document->userId,'provider_unavailable',$channels,$recipient,'Titan Communications provider is unavailable.',['delivery_id'=>$deliveryId]);$this->audit?->recordResult((string)$deliveryId,$result);return $result;}
        $response=$port->deliverPayslip(['tenant_company_id'=>$document->tenantCompanyId,'employee_ref'=>'user:'.$document->userId,'recipient'=>$recipient,'channels'=>$channels,'salary_slip_id'=>$document->salarySlipId,'period_from'=>$document->periodFrom,'period_to'=>$document->periodTo,'access_url'=>$accessUrl,'document_hash'=>hash('sha256',$document->html)]);
        $status=(string)($response['status']??'failed');$result=new PayslipDeliveryResult($document->userId,$status,$channels,$recipient,$response['message']??null,['delivery_id'=>$deliveryId,'provider_receipt_ref'=>$response['receipt_ref']??null]);$this->audit?->recordResult((string)$deliveryId,$result);return $result;
    }
}
