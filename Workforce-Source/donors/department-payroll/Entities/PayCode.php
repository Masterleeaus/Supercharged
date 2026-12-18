<?php

namespace App\Extensions\TitanPayroll\Entities;

use App\Models\BaseModel;
use App\Traits\HasCompany;

class PayCode extends BaseModel
{
    use HasCompany;

    protected $guarded = ['id'];

}
