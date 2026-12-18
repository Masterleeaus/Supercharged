<?php
declare(strict_types=1); namespace App\Extensions\TitanPeople\System\Privacy; final class PeopleRetentionPolicy { public function uninstallDeletesPeopleData():bool{return false;} public function legalHoldWins():bool{return true;} public function documentDeletionRequiresGovernance():bool{return true;} }
