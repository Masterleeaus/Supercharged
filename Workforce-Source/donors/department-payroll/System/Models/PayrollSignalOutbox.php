<?php
declare(strict_types=1);
namespace App\Extensions\TitanPayroll\System\Models;
use Illuminate\Database\Eloquent\Model;
final class PayrollSignalOutbox extends Model
{
    protected $table='ext_titan_payroll_signal_outbox';protected $guarded=[];protected $casts=['payload'=>'array'];
}
