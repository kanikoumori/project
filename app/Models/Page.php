<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Page extends Model
{
    protected $fillable = [
        'site_id',
        'title',
        'slug',
        'sort_order',
        'is_home',
        'status',
    ];

    protected $attributes = [
        'revision' => 0,
    ];

    protected $casts = [
        'revision' => 'integer',
        'is_home' => 'boolean',
    ];

    public function site()
    {
        return $this->belongsTo(Site::class);
    }

    public function blocks()
    {
        return $this->hasMany(Block::class);
    }

    public function histories()
    {
        return $this->hasMany(PageHistory::class);
    }

    public function publication()
    {
        return $this->hasOne(PagePublication::class);
    }

    public function formSubmissions(): \Illuminate\Database\Eloquent\Relations\HasMany
    {
        return $this->hasMany(FormSubmission::class);
    }

}
