# Engine runtime register

Owner directive 2026-12-16: preserve original engines wherever practical; selective conversion is an evidence-based exception. Programme #851, contract #853, PHP runtime #856, importer #857, pilots #859. Post-MVP implementation and activation after #473 GO. The authoritative capability ownership registry is [CAPABILITY_REGISTRY.json](CAPABILITY_REGISTRY.json) on main; all claims use current blob SHA and normal path claims. Production routing uses approved manifests, never development claims. Prior [conversion assessment PR #850](https://github.com/Masterleeaus/Supercharged/pull/850) is preserved; its conversion preference is superseded, not its evidence.

## Pass 01 — dependencies and runtime qualification (not integrated)

PHP lead: worker, compatibility adapters, dependency groups, original PHP packages, importer, runtime-side security, approved specialist runtimes. Gateway/native lead: gateway, broker, canonical native adapters. #853 has proposed contract and PHP lead acknowledgement; other acknowledgement and freeze are not yet verified. No application edits or implementation lease.

| Pilot | Original source and evidence | Disposition |
|---|---|---|
| Financial v0.4.0 | Library /MASTER Software/Masters/Operations/Titan Financial Engine/Titan Financial Engine Master v0.4.0.zip; SHA256 8c36b99bea0970e412682a222a264abc0d9e673910b8bf46d5548f68462db06f; 144 entries, 104 PHP. Original standalone tests 45/45. | Preserve original pure MarginApprovalService and Decimal first; extend to quote pricing, labour, materials, break-even only after separate capability checks. #792 owns canonical quote state. |
| Risk v1.0.0-rc.4 | Library /MASTER Software/Masters/Platform/Titan Risk Engine/Titan Risk Engine Master v1.0.0-rc.4.zip; SHA256 9f434be5d91c9bca8749e677dc8e649685c6cb55691a6024f6649298c3fe7f18; 326 entries, 214 PHP. | BaselineRiskScorer uses local enums/value objects and DateTimeImmutable; DeterministicRiskPolicyResolver uses store contracts. StaticRiskPolicyRegistry available. DatabaseRiskPolicyChangeStore/OverlayStore use Illuminate ConnectionInterface. Preserve pure scoring; inject reviewed read-only projections for policy context; native approvals final. Tests not run. |
| Locker v1.1.0-alpha.7 | Library /MASTER Software/Masters/Platform/Titan Locker/Titan Locker Master v1.1.0-alpha.7.zip; SHA256 6c551f0ca698706bbbedbde241e1de175e56628548741383bfe1b9caf1faf294; 112 entries, 54 PHP. | InventoryQuantityPolicy and StockMovementPolicy use InvalidArgumentException only at direct import boundary; JobConsumptionService, ReorderService, AllocationService depend on CRM company scope, Illuminate ConnectionInterface and Str. Keep canonical transaction/stock authority, no unrestricted DB; broker projections and typed proposals. Original standalone convergence test present; not run. |

No Composer manifest or licence filename observed in these archive inventories; provenance/licensing review remains mandatory. No package installed or donor binaries committed. All donor versions are candidates pending native comparisons and capability claims. Runtime selection: preserve original code when dependency closure and tests support it; do not duplicate working native capabilities.

## Financial pilot baseline

Reviewed paths: System/Commercial/Services/MarginApprovalService.php and System/Calculating/Support/Decimal.php. Both use PHP standard library only. Direct load succeeds on PHP 8.4.24 NTS, x86_64, 64-bit integers, even with php -n. No Laravel bootstrap, Composer, database or AI provider used. Full original suite tests/run.php passed 45/45 after extracting view fixtures (prior incomplete extraction initially failed two tests). Original threshold logic: below block => blocked; below approval => approval_required; otherwise approved; reversed thresholds invalid. Require explicit trusted policy, validated decimal strings, bounds and no implication of actual action approval. Decimal uses signed scaled integers; overflow and conservative financial floor rounding must be independently checked before using broader cost/discount methods.

Measured 2026-12-15 UTC, local single process, anonymous pipes, 100 warmups, 10,000 measured sequential request/response pairs, 4 rotating threshold/error vectors, 50 one-shot processes. All 10,154 responses validated. No network, gateway, broker or concurrent load. Worker ran php -n -d memory_limit=32M -d allow_url_fopen=0 -d display_errors=0, with minimal PATH environment. Local isolation is not production sandbox certification.

| Metric | Result |
|---|---:|
| Persistent round-trip p50 | 0.0317 ms |
| Persistent round-trip p95 | 0.0603 ms |
| Sequential throughput | 26,875 requests/s |
| Observed worker VmRSS | 9,792 kB |
| One-shot process p50 | 8.595 ms |
| One-shot process p95 | 11.6692 ms |

RoadRunner, FrankenPHP, Composer and Docker executables not available in this environment. No comparative numbers or production runtime decision claimed. Minimal persistent CLI worker is the baseline to beat; compare production transport authentication, supervisor/cancellation, memory, queue saturation, per-request reset, crash recovery, deployment compatibility and p50/p95 under identical concurrency. Consider RoadRunner/FrankenPHP only if measurable operational benefits justify added dependencies. Production worker must be private, authenticated, least privilege, no public endpoint, no raw credentials/DB, bounded filesystem/network/CPU/memory/process count, and must not compromise native startup. Use pinned reviewed Composer groups for compatible dependencies; separate worker pools if conflicting classes/versions cannot be isolated. No Laravel app unless proven necessary. Framework facades/database writes cannot be emulated as unrestricted authority.

## Reproduction — local experiment only

Extract the reviewed financial archive into a disposable directory after checking archive entries for traversal/symlinks; keep original paths. Run original tests: php tests/run.php from extracted root. For the microbenchmark, save the following as bench-worker.php in that root (not a production adapter or frozen #853 contract).

```php
<?php
declare(strict_types=1);
require __DIR__.'/System/Calculating/Support/Decimal.php';
require __DIR__.'/System/Commercial/Services/MarginApprovalService.php';
use App\Extensions\TitanFinancialEngine\System\Commercial\Services\MarginApprovalService;
$service = new MarginApprovalService();
while (($line = fgets(STDIN,4097)) !== false) {
    try {
        if (!str_ends_with($line,"\n") || strlen($line)>4096) exit(2);
        $r=json_decode($line,true,8,JSON_THROW_ON_ERROR);
        if (!is_array($r)||count($r)!==3||array_diff(array_keys($r),['margin','approval','block'])) throw new InvalidArgumentException();
        foreach (['margin','approval','block'] as $k)
            if (!isset($r[$k])||!is_string($r[$k])||!preg_match('/^-?\d{1,3}(?:\.\d{1,4})?$/D',$r[$k])) throw new InvalidArgumentException();
        echo json_encode($service->evaluate($r['margin'],['approval_below_percent'=>$r['approval'],'block_below_percent'=>$r['block']]),JSON_THROW_ON_ERROR)."\n";
    } catch (Throwable $e) { echo "{\"error\":\"invalid_input\"}\n"; }
}
```

Drive with a host process using line-delimited JSON and monotonic time around write/flush/read. The exact four vectors are margin 14.9999/15/25 with approval 25 and block 15, expected blocked/approval_required/approved; margin 0 with approval 15 and block 25, expected invalid_input. Use 100 warmups then 10,000 rotating vectors; assert every response. For cold measurements spawn same command 50 times and send first vector. Record median, sorted 95th percentile, elapsed throughput and /proc/PID/status VmRSS. This small harness does not prove production authentication, timeout termination, frame resynchronization, tenant isolation, schema validation or arbitrary-code containment.

## Importer and outstanding work

#857: static ZIP inspection, path safety and size caps, inventory/hash and PHP namespace/import/class/method analysis, Composer manifests/lock and framework dependency detection, candidate manifest/adapter/test scaffolding, licence/SBOM and security review; never auto-install or execute. Automated duplicate classification remains provisional and all source alternatives go to current capability owner. Reuse discovery registry and existing native catalogue. No importer implementation yet.

Next: explicit contract agreement #853 and shared fixtures, verified release gate #473, CAS capability claim and file claim, benchmark actual runtime options and implement supervised private worker. First real integration must run the original pure financial capability via frozen gateway contract with receipt, validated data and error mapping. No production runtime or gateway integration exists yet. Reconcile #850 when independently merged; do not discard historical evidence.


## Pass 02 — original Risk, Prime and Locker tests (2026-12-16 AEDT)

Re-read discovery README; Titan Prime gateway identified. Gateway lead has claimed #853 and acknowledged initial contract with wire refinements; PHP lead ACKed refinements on #853, exact schema/fixtures not yet accessible and not frozen. No application implementation. The shared registry CAS update contributes Prime as an alternative to the existing gateway owner, not a competing gateway.

| Original donor command (run from extracted archive root) | Actual result |
|---|---|
| Risk: php -n tests/Smoke/pass2c_smoke.php | PASS |
| Risk: php -n tests/Pass7/FailClosedGateSmokeTest.php | PASS |
| Risk: php -n tests/Benchmarks/pass7_scorer_benchmark.php | PASS; 2,000 iterations p99 0.0034 ms; instrumented rerun p99 0.0059 ms |
| Prime: php -n tests/smoke/pass3_engine_gateway_smoke.php | PASS |
| Locker: php -n tests/standalone-agent3-titan-apps-convergence.php | PASS |
| Locker: python tests/standalone/verify_locker_assets_convergence.py . | FAIL (one failure: version) |

Original archives path/symlink and aggregate expansion checks performed before extraction; execution bounded with timeout and PHP memory limit, allow_url_fopen=0, no host bootstrap. These are targeted original tests, not full package, production sandbox or Supercharged integration tests. Locker manifest reports 1.1.0-alpha.7; Python test explicitly expects 1.1.0-alpha.6. Preserve failure; verify lineage before correcting test.

### Observed dependency closure
Risk benchmark loaded 12 donor source files, no Laravel: System/Enums/{ConnectivityState,Reversibility,RiskDecision,RiskLevel}.php; System/Services/{BaselineRiskScorer,MitigationSuggestionGenerator}.php; System/ValueObjects/{RiskAssessment,RiskContext,RiskFieldConstraints,RiskImpactVector,RiskReason,RiskRemediation}.php. Preserve actual scorer, but context/impact provenance must be host-derived, risk recommendation never authority. Score benchmark measures assess() only, not gateway overhead. Risk manifest no mandatory extension dependencies; optional signal/command-bus/assurance/autonomy/shield/model-council/rewind dependencies must remain optional. Full policy/runtime closure not proven.

Titan Prime Master v0.4.0.zip, Library /MASTER Software/Masters/Platform/Titan Prime, SHA256 f8d7ba4842709d12b56bfab5a29314b38b44a206377fd8c312baf6f56f5da69a. Smoke loaded 28 original donor source files (gateway contracts, data, enum, services, payload guard, fail-closed bridge, TraceContext); no Laravel bootstrap. Full extension manifest requires Titan Signal and Titan Command Bus; gateway smoke does not. Reuse exception sanitization, response identity rejection, unbound bridge unavailability and causal trace fixtures. Gateway lead owns selection; no original bridge activation.

Locker manifest requires CRM >=1.3.0-alpha.17 and Titan Assets >=0.2.0-alpha.2; do not pull in either historical database authority. Pure policy files directly load without framework. Actual boundary probes using original classes:
- InventoryQuantityPolicy::assertAvailable(2,1,NAN) accepted. +INF, -INF and zero requested rejected; 1.000001 accepted (existing tolerance). All quantities, including available/reserved inputs, require finite bounds and explicit fixed-point scale before domain use.
- StockMovementPolicy::assertQuantity('receive',NAN/+INF) accepted; 'adjust' accepted NAN/+INF/-INF. Preserve legitimate signed adjustment semantics but reject non-finite and out-of-range input, validate shape and rounding in approved adapter; native broker must revalidate canonical stock mutation.
- PHP json_decode with JSON_THROW_ON_ERROR silently accepts duplicate JSON members: {"a":1,"a":2} yields a=2. Do not rely on that flag for strict wire validation. Require duplicate-member rejection before ordinary decoding (including nested objects and escaped equivalent names), strict UTF-8, numeric bounds and size/depth limits. Gateway lead notified on #853.

Next eligible work: review exact #853 schema and fixtures once published, identify any implementation discrepancies and explicitly freeze together; continue standalone dependency preparation until #473 GO. No contract-dependent code written. Both risk and inventory need native equivalence review and individual capability claims before integration. No source files modified in original donors.


## Pass 03 — exact shared contract review and cross-language wire vectors

Reviewed gateway lead's PR #863 at head dfe0a6e8d9ee572baa309a80d17a4c11a0242002; schema blob fb7ed86cb025d6e893f38bede51a8d516edf3cbd and fixture blob 7d4cd9624a62e5e9e30b26dba2f4d99d202cd5e9. An independently written limited JavaScript structural checker covering the observed keywords agreed with 16/16 fixtures. Not a full Draft 2020-12 validator certification. Additional probes rejected unsafe integers, fractional timeout, nested prohibited property and duplicate permissions. Structural validation alone accepts excessive nesting, pure capability grants, remote/invalid/unrestricted embedded schemas; these require the separate semantic/raw-wire gates already described in the proposal.

PHP 8.4.24 -n actual decoder results: 1.0 and 1e0 become float 1.0; -0 becomes int 0; 9007199254740992 becomes an int outside JS safe range; 1e309 becomes INF; escaped duplicate key {"a":1,"\\u0061":2} collapses to a=2. Preserve object-versus-array and numeric key spelling (stdClass, not associative arrays); reject invalid Unicode, duplicate decoded names, unsafe/noncanonical numeric lexemes before materialization. Lone surrogate throws JsonException.

### Restricted canonical byte vectors (proposed)

Node 22 generated eight canonical JSON byte strings with UTF-16 member ordering for the permitted integer-only subset. PHP and Python independently checked all eight SHA-256 digests, UTF-8 byte lengths and 4-byte unsigned big-endian prefixes; 8/8 each. This checks byte compatibility, not an independent complete RFC8785 canonicalizer. Empty array is a value/digest vector, not an admissible root message.

| Canonical bytes (UTF-8) | Bytes | Prefix hex | SHA-256 |
|---|---:|---|---|
| {"a":1,"z":2} | 13 | 0000000d | 99168216144c7fed5d4c54916cf98d9c66096280c04a499822a99b6658bd177a |
| {} | 2 | 00000002 | 44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a |
| [] | 2 | 00000002 | 4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945 |
| {"10":"ten","2":"two"} | 22 | 00000016 | b71e124675fc80e7314688bffdb68e83515851fb51474125db9a0c4c8aca3808 |
| {"𐀀":2,"":1} (U+10000, U+E000) | 18 | 00000012 | 9d4cdc71dda603c42f9b21d88d0c2ffc31a76cd1bd461d7359406cf169845f1e |
| {"cost":{"amount":"12.34","currency":"AUD","scale":2}} | 54 | 00000036 | 2e8ee783b7305211514f773b09e70ead55773349843eb29a78510f2024d0ce3b |
| {"max":9007199254740991,"min":-9007199254740991} | 48 | 00000030 | 63546eb60913dcb1cdd5118f7bf4885beed344af930c8a9d5f38fad243fd4819 |
| Escaped string x: a newline b tab quote backslash slash é | 21 | 00000015 | 144f984dbe99c3811e6eb3cc28c83d079af99907f7165ce837da7d32ec175fba |

Review posted #853/#863. Overall direction accepted; exact digest preimages, stable logical-operation uniqueness/idempotency scope, zero/truncated/oversize framing behavior, depth convention, output envelope vs output value caps and embedded schema approval gates require final agreement. No competing changes to gateway contract files. #473 remains HOLD. No app implementation.

Independent MVP review #832: exact head 58d8fb077f8361b633ca097e47e2d803e262492f, oracle blob ec60e52b1423f0140d02a83088c08bf01ed5a921 verified with git hash-object, 31/31 independent Node assertions pass and zero input getter/method invocations. GitHub PR checks run 49494484321: 22/22 success, lint 49494484353 success. Review comment submitted; latest mergeable=false, no merge attempted, formal identity-distinct approval still unverified. Not a release/staging acceptance claim.
