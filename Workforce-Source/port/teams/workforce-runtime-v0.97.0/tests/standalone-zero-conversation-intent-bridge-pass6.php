<?php

declare(strict_types=1);
$root=dirname(__DIR__);
foreach ([
'System/Zero/Intent/Enums/ZeroInputModality.php','System/Zero/Intent/Enums/ZeroIntentResolutionStatus.php','System/Zero/Intent/Enums/ZeroIntentConfidenceBand.php',
'System/Zero/Intent/ValueObjects/ZeroIntentRequest.php','System/Zero/Intent/ValueObjects/ZeroIntentNode.php','System/Zero/Intent/ValueObjects/ZeroIntentGraph.php','System/Zero/Intent/ValueObjects/ZeroIntentResolution.php','System/Zero/Intent/Contracts/ZeroIntentResolverContract.php','System/Zero/Intent/Services/ZeroBaselineIntentClassifier.php',
'System/Zero/Conversation/Contracts/ZeroConversationContextStoreContract.php','System/Zero/Conversation/ValueObjects/ZeroConversationContext.php','System/Zero/Conversation/Services/ZeroInMemoryConversationContextStore.php','System/Zero/Conversation/Services/ZeroConversationContextService.php',
'System/Zero/Intent/Services/ZeroIntentResolutionService.php'] as $r) require_once $root.'/'.$r;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroBaselineIntentClassifier;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\Services\ZeroIntentResolutionService;
use App\Extensions\TitanAIWorkforce\System\Zero\Intent\ValueObjects\ZeroIntentRequest;
use App\Extensions\TitanAIWorkforce\System\Zero\Conversation\Services\ZeroInMemoryConversationContextStore;
use App\Extensions\TitanAIWorkforce\System\Zero\Conversation\Services\ZeroConversationContextService;
$fail=static function(string $m):never{fwrite(STDERR,"FAIL: $m\n");exit(1);};
$cs=new ZeroConversationContextService(new ZeroInMemoryConversationContextStore());
$c=$cs->open(47,'conv-bridge','owner-9'); $cs->rememberEntity($c,'customer','crm.customer:47','Mrs Smith',['customer_id'=>47]); $cs->setActiveObject($c,'quote','crm.quote:9001');
$r=new ZeroIntentResolutionService(new ZeroBaselineIntentClassifier(),null,null,null,$cs);
$out=$r->resolve(ZeroIntentRequest::fromArray(['company_id'=>47,'actor_id'=>'owner-9','conversation_id'=>'conv-bridge','message'=>'Schedule her for Thursday']))->toArray();
$meta=$out['intent_graph']['nodes'][0]['metadata']??[];
if (($meta['conversation_context']['entities']['customer']['ref']??null)!=='crm.customer:47') $fail('resolver did not load persisted customer context');
if (($meta['conversation_context']['active_objects']['quote']['ref']??null)!=='crm.quote:9001') $fail('resolver did not load active object');
if (($out['metadata']['conversation_context_loaded']??false)!==true) $fail('resolver metadata missing context loaded flag');
if (($out['metadata']['conversation_context_persisted']??false)!==true) $fail('current user turn not persisted');
$loaded=$cs->load(47,'conv-bridge','owner-9')->toArray(); if(count($loaded['turns'])!==1) $fail('resolver did not persist current turn');
if (($out['safety']['execution_authority_granted']??true)!==false) $fail('conversation bridge granted authority');
echo "PASS: Zero Conversation Intent Bridge Pass 6\n";
