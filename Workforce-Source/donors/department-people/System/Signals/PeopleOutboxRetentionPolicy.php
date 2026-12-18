<?php
declare(strict_types=1); namespace App\Extensions\TitanPeople\System\Signals; final class PeopleOutboxRetentionPolicy { public function publishedRetentionDays():int{return 30;} public function pendingRetentionDays():int{return 90;} }
