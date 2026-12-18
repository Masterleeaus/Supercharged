<?php
declare(strict_types=1);$root=dirname(__DIR__);foreach(['System/Zero/LocalAI/Services/ZeroLocalAiRuntimePolicy.php'] as $r)require_once $root.'/'.$r;
use App\Extensions\TitanAIWorkforce\System\Zero\LocalAI\Services\ZeroLocalAiRuntimePolicy;$f=static function(string $m):never{fwrite(STDERR,"FAIL: $m\n");exit(1);};$s=new ZeroLocalAiRuntimePolicy();
$a=$s->select(['webgpu'=>true,'wasm'=>true,'memory_gb'=>8,'mobile'=>true],['task'=>'embedding']);if(($a['runtime']??null)!=='webgpu')$f('WebGPU should win');
$b=$s->select(['webgpu'=>false,'wasm'=>true,'memory_gb'=>3,'mobile'=>true],['task'=>'entity_extraction']);if(($b['runtime']??null)!=='wasm')$f('WASM fallback missing');
$c=$s->select(['webgpu'=>false,'wasm'=>false],['task'=>'embedding']);if(($c['runtime']??null)!=='unavailable')$f('must fail closed');
$d=$s->select(['webgpu'=>true,'wasm'=>true,'memory_gb'=>2,'mobile'=>true],['task'=>'small_llm']);if(($d['allowed']??true)!==false)$f('small LLM should be denied on constrained profile');
if(($a['privacy']['cloud_inference']??true)!==false)$f('local runtime must not imply cloud');echo "PASS: Zero Local AI Pass 9\n";