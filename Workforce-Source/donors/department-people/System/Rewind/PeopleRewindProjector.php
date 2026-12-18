<?php
declare(strict_types=1);
namespace App\Extensions\TitanPeople\System\Rewind;
final class PeopleRewindProjector { public function project(array $events): array { return array_values(array_map(fn(array $e)=>['event_id'=>$e['event_id']??null,'event_type'=>$e['event_type']??null,'subject_public_id'=>$e['subject_public_id']??null,'facts'=>$e['facts']??[]],$events)); } }
