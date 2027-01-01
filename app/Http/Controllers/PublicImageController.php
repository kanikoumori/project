<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Models\Image;
use App\Models\PagePublication;
use App\Services\ImageBinaryStorage;
use Illuminate\Http\Response;
use JsonException;

class PublicImageController extends Controller
{
    public function __construct(
        private readonly ImageBinaryStorage $storage
    ) {
    }

    public function show(string $site, string $image): Response
    {
        $siteId = $this->positiveId($site);
        $imageId = $this->positiveId($image);

        $metadata = Image::query()
            ->select(['id', 'site_id', 'mime_type', 'file_size'])
            ->where('site_id', $siteId)
            ->findOrFail($imageId);

        abort_unless(
            $this->isPublishedReference($siteId, $imageId),
            404
        );

        $bytes = $this->storage->read($imageId, $siteId);

        abort_if($bytes === null, 404);

        abort_unless(
            in_array($metadata->mime_type, [
                'image/jpeg',
                'image/png',
                'image/gif',
                'image/webp',
            ], true)
            && strlen($bytes) === $metadata->file_size,
            500
        );

        return response($bytes, 200, [
            'Content-Type' => $metadata->mime_type,
            'Content-Length' => (string) strlen($bytes),
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'no-store',
        ]);
    }

    private function isPublishedReference(
        int $siteId,
        int $imageId
    ): bool {
        $publications = PagePublication::query()
            ->select(['id', 'snapshot'])
            ->where('site_id', $siteId)
            ->whereNull('unpublished_at')
            ->lazyById(20);

        foreach ($publications as $publication) {
            $raw = $publication->getRawOriginal('snapshot');

            if (!is_string($raw)) {
                continue;
            }

            try {
                $snapshot = json_decode(
                    $raw,
                    false,
                    512,
                    JSON_THROW_ON_ERROR
                );
            } catch (JsonException) {
                continue;
            }

            if (
                !is_object($snapshot)
                || !is_array($snapshot->blocks ?? null)
            ) {
                continue;
            }

            foreach ($snapshot->blocks as $block) {
                if (
                    is_object($block)
                    && ($block->type ?? null) === 'image'
                    && is_object($block->data ?? null)
                    && ($block->data->image_id ?? null) === $imageId
                ) {
                    return true;
                }
            }
        }

        return false;
    }

    private function positiveId(string $value): int
    {
        $id = filter_var(
            $value,
            FILTER_VALIDATE_INT,
            ['options' => ['min_range' => 1]]
        );

        abort_if($id === false, 404);

        return $id;
    }
}