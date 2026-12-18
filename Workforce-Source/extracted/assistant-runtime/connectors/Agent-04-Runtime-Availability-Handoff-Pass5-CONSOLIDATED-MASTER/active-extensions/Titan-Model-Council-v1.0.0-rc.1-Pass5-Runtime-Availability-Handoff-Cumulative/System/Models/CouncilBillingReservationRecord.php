<?php

declare(strict_types=1);

namespace App\Extensions\TitanModelCouncil\System\Models;

use Illuminate\Database\Eloquent\Model;
use App\Extensions\TitanModelCouncil\System\Models\Concerns\HasCanonicalCompanyIdCompatibility;

final class CouncilBillingReservationRecord extends Model
{
    use HasCanonicalCompanyIdCompatibility;

    protected $table = 'titan_model_council_billing_reservations';
    protected $guarded = [];

    protected $casts = [
        'company_id' => 'integer',
        'company_id' => 'integer',
            'tenant_company_id' => 'integer',
        'user_id' => 'integer',
        'reserved_credits' => 'integer',
        'settled_credits' => 'integer',
        'released_credits' => 'integer',
        'reserved_components' => 'array',
        'settled_components' => 'array',
        'reserved_at' => 'datetime',
        'settled_at' => 'datetime',
        'released_at' => 'datetime',
    ];
}
