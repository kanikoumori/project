<?php

namespace App\Services;

use App\Models\Page;
use Illuminate\Database\Eloquent\Builder;
use RuntimeException;

final class PagePublicationSummary
{
    public function query(): Builder
    {
        return Page::query()
            ->leftJoin('page_publications as pp', function ($join) {
                $join->on('pp.page_id', '=', 'pages.id')
                    ->on('pp.site_id', '=', 'pages.site_id');
            })
            ->select('pages.*')
            ->addSelect([
                'pp.id as publication_record_id',
                'pp.published_slug as publication_slug',
                'pp.source_revision as publication_revision',
                'pp.unpublished_at as publication_stopped_at',
            ]);
    }

    public function serialize(Page $page): array
    {
        $attributes = $page->getAttributes();
        $result = $page->attributesToArray();

        foreach ([
            'publication_record_id',
            'publication_slug',
            'publication_revision',
            'publication_stopped_at',
        ] as $field) {
            if (!array_key_exists($field, $attributes)) {
                throw new RuntimeException(
                    'PUBLICATION_SUMMARY_NOT_LOADED'
                );
            }

            unset($result[$field]);
        }

        if ($attributes['publication_record_id'] === null) {
            $result['publication'] = [
                'status' => 'never_published',
                'published_slug' => null,
                'public_url' => null,
                'source_revision' => null,
                'has_unpublished_changes' => false,
            ];

            return $result;
        }

        $sourceRevision = (int) $attributes['publication_revision'];
        $slug = $attributes['publication_slug'];

        if (
            $attributes['publication_revision'] === null
            || $sourceRevision < 0
            || $sourceRevision > $page->revision
            || !is_string($slug)
            || $slug === ''
        ) {
            throw new RuntimeException(
                'PUBLICATION_INTEGRITY_ERROR'
            );
        }

        $published = $attributes['publication_stopped_at'] === null;

        $result['publication'] = [
            'status' => $published ? 'published' : 'unpublished',
            'published_slug' => $slug,
            'public_url' => $published
                ? '/s/' . $page->site_id . '/' . rawurlencode($slug)
                : null,
            'source_revision' => $sourceRevision,
            'has_unpublished_changes' =>
                $page->revision !== $sourceRevision,
        ];

        return $result;
    }
}
