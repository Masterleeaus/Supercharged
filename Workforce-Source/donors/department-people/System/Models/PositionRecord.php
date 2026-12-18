<?php
declare(strict_types=1);namespace App\Extensions\TitanPeople\System\Models;use Illuminate\Database\Eloquent\Model;final class PositionRecord extends Model{protected $table='titan_people_positions';protected $guarded=['id','tenant_company_id'];}
