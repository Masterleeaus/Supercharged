<?php
spl_autoload_register(function($class){
    $p='Titan\\WorkerEvidence\\';
    if(!str_starts_with($class,$p)) return;
    $f=dirname(__DIR__).'/runtime/'.substr($class,strlen($p)).'.php';
    if(is_file($f)) require $f;
});
use Titan\WorkerEvidence\EvidenceEnvelopeValidator;
use Titan\WorkerEvidence\MaterialActionCompletionGuard;
use Titan\WorkerEvidence\WorkerHandoffBuilder;
use Titan\WorkerEvidence\ExpectedEffectGuard;

$rec=json_decode(file_get_contents(dirname(__DIR__).'/examples/material-recommendation.example.json'),true);
$v=new EvidenceEnvelopeValidator();
$r=$v->validateRecommendation($rec);
if(!$r['valid']) throw new RuntimeException('recommendation invalid:'.implode(',',$r['errors']));
$bad=$rec; $bad['evidence']=[];
if($v->validateRecommendation($bad)['valid']) throw new RuntimeException('missing evidence accepted');

$action=[
 'action_id'=>'a1','worker_actor_id'=>'actor_ai_42','company_id'=>'company_demo','capability'=>'crm.invoice.prepare',
 'evidence'=>$rec['evidence'],'evidence_state'=>'verified','explanation'=>['summary'=>'prepare invoice'],
 'expected_effect'=>['description'=>'invoice draft'],'risk'=>'medium','urgency'=>'urgent',
 'authority_required'=>['approval_required'=>true],'idempotency_key'=>'idem1',
 'trace_id'=>'trace_1','correlation_id'=>'corr_1'
];
if(!$v->validateMaterialAction($action)['valid']) throw new RuntimeException('action invalid');

$guard=new MaterialActionCompletionGuard();
if($guard->canComplete($action,null,null,false)['allowed']) throw new RuntimeException('completed without receipt');
$receipt=[
 'receipt_ref'=>'rcpt1','company_id'=>'company_demo','action_id'=>'a1','capability'=>'crm.invoice.prepare',
 'idempotency_key'=>'idem1','status'=>'succeeded','source_provider'=>'command_bus','source_revision'=>'1','authoritative'=>true
];
if(!$guard->canComplete($action,$receipt,null,false)['allowed']) throw new RuntimeException('valid receipt rejected');
if($guard->canComplete($action,$receipt,null,true)['allowed']) throw new RuntimeException('verification bypassed');
$verification=[
 'verification_id'=>'ver1','company_id'=>'company_demo','action_id'=>'a1',
 'verification_state'=>'verified_success','evidence'=>['ev_post_1'],'authoritative_state_ref'=>'invoice:inv1','verified_at'=>gmdate('c')
];
if(!$guard->canComplete($action,$receipt,$verification,true)['allowed']) throw new RuntimeException('verified action rejected');

$from=['actor_id'=>'w1','company_id'=>'company_demo'];
$to=['actor_id'=>'w2','company_id'=>'company_demo'];
$handoff=(new WorkerHandoffBuilder())->build($from,$to,$rec,['rcpt1'],['ver1']);
if(count($handoff['evidence_refs'])!==1 || $handoff['immutable']!==true) throw new RuntimeException('handoff');

$eg=new ExpectedEffectGuard();
$e=$eg->normalize(['description'=>'increase collection rate']);
if($e['is_actual_outcome']!==false) throw new RuntimeException('expected became actual');
$outcome=$eg->verifiedOutcome($e,$verification);
if($outcome['actual_outcome_state']!=='verified') throw new RuntimeException('verified outcome');

echo "PASS recommendation evidence validation\n";
echo "PASS missing evidence rejection\n";
echo "PASS material action evidence validation\n";
echo "PASS receipt required\n";
echo "PASS post-action verification enforced\n";
echo "PASS immutable evidence handoff\n";
echo "PASS expected effect separated from actual outcome\n";
