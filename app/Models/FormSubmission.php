<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class FormSubmission extends Model
{
    public $timestamps = false;

    protected $guarded = ['*'];

    protected $hidden = [
        'answers',
    ];

    protected function casts(): array
    {
        return [
            'site_id' => 'integer',
            'page_id' => 'integer',
            'form_schema' => 'array',
            'answers' => 'array',
            'submitted_at' => 'datetime',
        ];
    }

    public function site(): BelongsTo
    {
        return $this->belongsTo(Site::class);
    }

    public function page(): BelongsTo
    {
        return $this->belongsTo(Page::class);
    }
}
