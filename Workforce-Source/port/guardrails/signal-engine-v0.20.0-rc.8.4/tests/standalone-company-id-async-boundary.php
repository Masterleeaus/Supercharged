<?php
$root = dirname(__DIR__);
$failures = [];
$projector = file_get_contents($root . '/System/Services/TraceEvaluationProjector.php');
$cert = file_get_contents($root . '/System/Services/SignalHostCertificationService.php');
$start = strpos($projector, 'updateOrCreate(');
$identity = $start === false ? '' : substr($projector, $start, 500);
if (strpos($identity, "'tenant_key' =>") !== false) {
    $failures[] = 'TraceEvaluationProjector still uses tenant_key in updateOrCreate identity.';
}
if (strpos($identity, "'company_id' => " . '$companyId') === false) {
    $failures[] = 'TraceEvaluationProjector does not use company_id as canonical updateOrCreate identity.';
}
foreach (['titan_signal_archive_catalog','titan_signal_pulse_projection_freshness'] as $table) {
    $needle = "'" . $table . "' =>";
    $pos = strpos($cert, $needle);
    $fragment = $pos === false ? '' : substr($cert, $pos, 400);
    if (strpos($fragment, "'company_id'") === false) {
        $failures[] = $table . ' host certification does not require company_id.';
    }
}
if ($failures) { fwrite(STDERR, implode("\n", $failures) . "\n"); exit(1); }
echo "PASS company_id async/projection boundary\n";
