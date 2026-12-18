<?php
$root=dirname(__DIR__,2);
$system=$root.'/System';
$bad=[];
$it=new RecursiveIteratorIterator(new RecursiveDirectoryIterator($system));
foreach($it as $f){
    if(!$f->isFile()||$f->getExtension()!=='php') continue;
    $s=file_get_contents($f->getPathname());
    if(preg_match("/where\\(\\s*['\"]tenant_key['\"]/",$s)) $bad[]=$f->getPathname().': tenant_key query boundary';
    if(preg_match("/(select|pluck|orderBy)\\(\\s*['\"]tenant_key['\"]/",$s)) $bad[]=$f->getPathname().': tenant_key scan boundary';
}
if($bad){fwrite(STDERR,implode("\n",$bad)."\n");exit(1);} 
$projector=file_get_contents($system.'/Services/PulseProjector.php');
if(!str_contains($projector,"'tenant_key' => \$tenantKey")) {fwrite(STDERR,"legacy tenant_key mirror no longer explicitly derived from company_id\n");exit(1);} 
$migration=file_get_contents($root.'/database/migrations/2026_08_31_000019_company_id_only_boundary.php');
if(!str_contains($migration,"DB::raw('tenant_key')")||!str_contains($migration,'sole canonical company boundary')){fwrite(STDERR,"compatibility migration missing\n");exit(1);} 
echo "verify_pass7_company_id_only_boundary PASS\n";
