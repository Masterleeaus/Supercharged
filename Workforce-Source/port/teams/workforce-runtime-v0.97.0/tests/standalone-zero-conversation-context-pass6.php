<?php

declare(strict_types=1);

$root = dirname(__DIR__);
foreach ([
    'System/Zero/Conversation/Contracts/ZeroConversationContextStoreContract.php',
    'System/Zero/Conversation/ValueObjects/ZeroConversationContext.php',
    'System/Zero/Conversation/Services/ZeroInMemoryConversationContextStore.php',
    'System/Zero/Conversation/Services/ZeroConversationContextService.php',
] as $relative) require_once $root.'/'.$relative;

use App\Extensions\TitanAIWorkforce\System\Zero\Conversation\Services\ZeroConversationContextService;
use App\Extensions\TitanAIWorkforce\System\Zero\Conversation\Services\ZeroInMemoryConversationContextStore;

$fail = static function (string $message): never { fwrite(STDERR, "FAIL: {$message}\n"); exit(1); };
$store = new ZeroInMemoryConversationContextStore();
$svc = new ZeroConversationContextService($store);

$ctx = $svc->open(47, 'conv-1', 'owner-9');
$svc->recordTurn($ctx, 'user', 'Quote Mrs Smith her usual rate');
$svc->rememberEntity($ctx, 'customer', 'crm.customer:47', 'Mrs Smith', ['customer_id'=>47]);
$svc->setActiveObject($ctx, 'quote', 'crm.quote:9001', ['status'=>'draft']);
$svc->setPendingClarification($ctx, 'clar-1', 'Which Thursday?', ['choices'=>['2026-08-27','2026-09-03']]);
$svc->setPendingApproval($ctx, 'approval-1', 'crm.quote.create', ['quote_id'=>9001]);
$svc->rememberAssumption($ctx, 'usual_rate', 320, 'historical_customer_rate', false);
$svc->recordOutcome($ctx, 'plan-1', 'prepared', ['quote_id'=>9001]);

$loaded = $svc->load(47, 'conv-1', 'owner-9');
if ($loaded === null) $fail('context not persisted');
$a = $loaded->toArray();
if (($a['company_id'] ?? null) !== 47) $fail('company boundary lost');
if (($a['active_objects']['quote']['ref'] ?? null) !== 'crm.quote:9001') $fail('active quote lost');
if (($a['entities']['customer']['ref'] ?? null) !== 'crm.customer:47') $fail('customer entity lost');
if (($a['pending_clarifications']['clar-1']['question'] ?? null) !== 'Which Thursday?') $fail('clarification lost');
if (($a['pending_approvals']['approval-1']['capability'] ?? null) !== 'crm.quote.create') $fail('approval lost');
if (($a['assumptions']['usual_rate']['value'] ?? null) !== 320) $fail('assumption lost');
if (($a['outcomes'][0]['status'] ?? null) !== 'prepared') $fail('outcome lost');
if (count($a['turns'] ?? []) !== 1) $fail('turn history lost');

if ($svc->load(48, 'conv-1', 'owner-9') !== null) $fail('cross-company context leak');
if ($svc->load(47, 'conv-1', 'other-actor') !== null) $fail('cross-actor context leak');

$resolved = $svc->resolveReference($loaded, 'her');
if (($resolved['ref'] ?? null) !== 'crm.customer:47') $fail('pronoun reference not resolved');
$that = $svc->resolveReference($loaded, 'that quote');
if (($that['ref'] ?? null) !== 'crm.quote:9001') $fail('active-object reference not resolved');

$svc->clearPendingClarification($loaded, 'clar-1');
$svc->clearPendingApproval($loaded, 'approval-1');
$again = $svc->load(47, 'conv-1', 'owner-9')->toArray();
if (($again['pending_clarifications'] ?? []) !== []) $fail('clarification did not clear');
if (($again['pending_approvals'] ?? []) !== []) $fail('approval did not clear');

if (($again['safety']['grants_authority'] ?? true) !== false) $fail('conversation context must not grant authority');
if (($again['safety']['executes_mutations'] ?? true) !== false) $fail('conversation context must not execute business mutations');

echo "PASS: Zero Conversation Context Pass 6\n";
