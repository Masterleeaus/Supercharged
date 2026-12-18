#!/usr/bin/env php
<?php

declare(strict_types=1);

use App\Extensions\TitanPayroll\System\Installer\PackageIntegrityVerifier;

$root = dirname(__DIR__);
require_once $root.'/System/Installer/PackageIntegrityVerifier.php';
$errors = [];

$integrity=(new PackageIntegrityVerifier())->verifyDirectory($root);
if (($integrity['ok']??false)!==true) foreach (($integrity['errors']??[]) as $e) $errors[]='integrity: '.$e;

$files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
$fqcns=[];$routes=[];$phpCount=0;$jsonCount=0;
foreach($files as $file){
    if(!$file->isFile()||$file->isLink()) continue;
    $path=$file->getPathname();$rel=str_replace('\\','/',substr($path,strlen($root)+1));
    if(str_ends_with($rel,'.json')){
        try{json_decode((string)file_get_contents($path),true,512,JSON_THROW_ON_ERROR);$jsonCount++;}catch(Throwable){$errors[]="json: invalid {$rel}";}
    }
    if(!str_ends_with($rel,'.php')) continue;
    $phpCount++;$src=(string)file_get_contents($path);
    $productionPhp=!str_starts_with($rel,'docs/reference/')&&!str_starts_with($rel,'tests/');
    if($productionPhp){
        foreach(['Modules'.'\\'.'Payroll','module'.'_path(','envato'.'_item_id','parent_'.'envato'.'_id'] as $needle) if(str_contains($src,$needle))$errors[]="legacy: {$needle} in {$rel}";
    }
    if($productionPhp&&preg_match('/namespace\s+([^;]+);/',$src,$n)&&preg_match('/\b(?:final\s+|abstract\s+)?(?:class|interface|trait|enum)\s+([A-Za-z_][A-Za-z0-9_]*)/',$src,$c)){
        $fq=trim($n[1]).'\\'.$c[1]; if(isset($fqcns[$fq]))$errors[]="duplicate FQCN: {$fq}"; else $fqcns[$fq]=$rel;
    }
    if(str_starts_with($rel,'routes/')){
        if(preg_match_all('/Route::(get|post|put|patch|delete)\s*\([^;]+?->name\([\'\"]([^\'\"]+)/s',$src,$m,PREG_SET_ORDER))foreach($m as $r){$method=strtolower($r[1]);$name=$r[2];if(isset($routes[$name]))$errors[]="duplicate route name: {$name}";else$routes[$name]=$rel;if($method==='get'&&preg_match('/(?:delete|destroy|approve|reject|finalize|lock|unlock|resend|update|store)/i',$name))$errors[]="state-changing GET candidate: {$name}";}
    }
}

foreach(['System/Http','routes'] as $dir){
    $base=$root.'/'.$dir;if(!is_dir($base))continue;
    $it=new RecursiveIteratorIterator(new RecursiveDirectoryIterator($base,FilesystemIterator::SKIP_DOTS));
    foreach($it as $file){
        if(!$file->isFile()||!str_ends_with($file->getFilename(),'.php'))continue;
        $src=(string)file_get_contents($file->getPathname());$rel=str_replace('\\','/',substr($file->getPathname(),strlen($root)+1));
        foreach([
            '/->input\([\'\"](?:tenant_company_id|company_id)[\'\"]/',
            '/\$request\s*\[[\'\"](?:tenant_company_id|company_id)[\'\"]\]/',
            '/request\s*\(\s*[\'\"](?:tenant_company_id|company_id)[\'\"]/'
        ] as $pattern) if(preg_match($pattern,$src))$errors[]="tenant authority: request tenant read in {$rel}";
    }
}


$out=['ok'=>$errors===[],'php_files'=>$phpCount,'json_files'=>$jsonCount,'integrity_files'=>(int)($integrity['verified_files']??0),'errors'=>array_values(array_unique($errors)),'host_certified'=>false];
echo json_encode($out,JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES).PHP_EOL;
exit($errors===[]?0:1);
