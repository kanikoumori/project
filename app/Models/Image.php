<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Image extends Model
{
    public const UPDATED_AT = null;

    protected $guarded = ['*'];

    protected $hidden = [
        'binary_data',
    ];

    protected function casts(): array
    {
        return [
            'site_id' => 'integer',
            'file_size' => 'integer',
            'created_at' => 'datetime',
        ];
    }

    public function site(): BelongsTo
    {
        return $this->belongsTo(Site::class);
    }
}
