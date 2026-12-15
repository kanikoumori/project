<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class PagePublication extends Model
{
    protected $guarded = ['*'];

    protected $casts = [
        'site_id' => 'integer',
        'page_id' => 'integer',
        'snapshot' => 'array',
        'source_revision' => 'integer',
        'published_at' => 'datetime',
        'unpublished_at' => 'datetime',
    ];

    public function site()
    {
        return $this->belongsTo(Site::class);
    }

    public function page()
    {
        return $this->belongsTo(Page::class);
    }
}
