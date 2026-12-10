<?php

namespace App\Http\Middleware;

use App\Http\Middleware\Concerns\PreservesBlockData;
use Illuminate\Foundation\Http\Middleware\ConvertEmptyStringsToNull;

class PreserveBlockEmptyStrings extends ConvertEmptyStringsToNull
{
    use PreservesBlockData;
}
