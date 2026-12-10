<?php

namespace App\Http\Middleware;

use App\Http\Middleware\Concerns\PreservesBlockData;
use Illuminate\Foundation\Http\Middleware\TrimStrings;

class PreserveBlockTrimStrings extends TrimStrings
{
    use PreservesBlockData;
}
