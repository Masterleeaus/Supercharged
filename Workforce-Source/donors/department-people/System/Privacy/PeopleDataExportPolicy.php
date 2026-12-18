<?php
declare(strict_types=1); namespace App\Extensions\TitanPeople\System\Privacy; final class PeopleDataExportPolicy { public function defaultExportFields():array{return ['public_id','employment_status','profile','organisation','lifecycle_history','leave_requests','leave_ledger','holiday_context','document_metadata'];} public function requiresExplicitSensitiveGrant():bool{return true;} }
