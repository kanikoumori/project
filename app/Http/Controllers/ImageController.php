<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Models\Image;
use App\Models\Site;
use App\Services\ImageBinaryStorage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

class ImageController extends Controller
{
    private const MAX_BYTES = 5242880;

    private const MIME_TYPES = [
        IMAGETYPE_JPEG => 'image/jpeg',
        IMAGETYPE_PNG => 'image/png',
        IMAGETYPE_GIF => 'image/gif',
        IMAGETYPE_WEBP => 'image/webp',
    ];

    public function __construct(
        private readonly ImageBinaryStorage $storage
    ) {
    }

    public function store(Request $request, string $site): JsonResponse
    {
        $siteId = $this->positiveId($site);
        $ownerSite = Site::query()->findOrFail($siteId);

        Gate::authorize('update', $ownerSite);

        if (!preg_match(
            '/^multipart\/form-data(?:\s*;|$)/i',
            $request->header('Content-Type', '')
        )) {
            return $this->invalid(
                'VALIDATION_ERROR',
                'A multipart file is required.'
            );
        }

        $file = $request->file('file');

        if (
            !$file instanceof UploadedFile
            || array_keys($request->allFiles()) !== ['file']
            || $request->request->all() !== []
        ) {
            return $this->invalid(
                'VALIDATION_ERROR',
                'Only one file field is accepted.'
            );
        }

        if (in_array($file->getError(), [
            UPLOAD_ERR_INI_SIZE,
            UPLOAD_ERR_FORM_SIZE,
        ], true)) {
            return $this->invalid(
                'IMAGE_TOO_LARGE',
                'Image size exceeds 5 MiB.'
            );
        }

        if (!$file->isValid()) {
            return $this->invalid(
                'VALIDATION_ERROR',
                'The uploaded file is invalid.'
            );
        }

        $size = $file->getSize();

        if ($size > self::MAX_BYTES) {
            return $this->invalid(
                'IMAGE_TOO_LARGE',
                'Image size exceeds 5 MiB.'
            );
        }

        if ($size <= 0) {
            return $this->invalid(
                'INVALID_IMAGE_TYPE',
                'Empty images are not accepted.'
            );
        }

        $filename = basename(
            str_replace('\\', '/', $file->getClientOriginalName())
        );

        if (
            $filename === ''
            || in_array($filename, ['.', '..'], true)
            || preg_match('//u', $filename) !== 1
            || preg_match('/[\x00-\x1F\x7F]/', $filename)
            || mb_strlen($filename, 'UTF-8') > 255
        ) {
            return $this->invalid(
                'VALIDATION_ERROR',
                'Invalid image filename.'
            );
        }

        $bytes = file_get_contents(
            $file->getPathname(),
            false,
            null,
            0,
            self::MAX_BYTES + 1
        );

        if (!is_string($bytes) || $bytes === '') {
            return $this->invalid(
                'VALIDATION_ERROR',
                'Image data could not be read.'
            );
        }

        if (strlen($bytes) > self::MAX_BYTES) {
            return $this->invalid(
                'IMAGE_TOO_LARGE',
                'Image size exceeds 5 MiB.'
            );
        }

        $mime = (new \finfo(FILEINFO_MIME_TYPE))->buffer($bytes);
        $info = @getimagesizefromstring($bytes);
        $detected = self::MIME_TYPES[$info[2] ?? 0] ?? null;

        if (
            $detected === null
            || $mime !== $detected
            || ($info[0] ?? 0) <= 0
            || ($info[1] ?? 0) <= 0
        ) {
            return $this->invalid(
                'INVALID_IMAGE_TYPE',
                'Only JPEG, PNG, GIF and WebP images are accepted.'
            );
        }

        $id = DB::transaction(function () use (
            $siteId,
            $filename,
            $detected,
            $bytes
        ): int {
            $lockedSite = Site::query()
                ->lockForUpdate()
                ->findOrFail($siteId);

            Gate::authorize('update', $lockedSite);

            return $this->storage->insert(
                $siteId,
                $filename,
                $detected,
                $bytes
            );
        });

        return response()->json([
            'id' => $id,
            'site_id' => $siteId,
            'filename' => $filename,
            'mime_type' => $detected,
            'file_size' => strlen($bytes),
            'url' => "/images/{$id}",
        ], 201);
    }

    public function show(string $image): Response
    {
        $imageId = $this->positiveId($image);

        $metadata = Image::query()
            ->select(['id', 'site_id', 'mime_type', 'file_size'])
            ->findOrFail($imageId);

        $site = Site::query()->findOrFail($metadata->site_id);

        Gate::authorize('view', $site);

        $bytes = $this->storage->read(
            $imageId,
            $metadata->site_id
        );

        abort_if($bytes === null, 404);

        abort_unless(
            in_array($metadata->mime_type, self::MIME_TYPES, true)
            && strlen($bytes) === $metadata->file_size,
            500
        );

        return response($bytes, 200, [
            'Content-Type' => $metadata->mime_type,
            'Content-Length' => (string) strlen($bytes),
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'no-store, private',
        ]);
    }

    private function positiveId(string $value): int
    {
        $id = filter_var($value, FILTER_VALIDATE_INT, [
            'options' => ['min_range' => 1],
        ]);

        abort_if($id === false, 404);

        return $id;
    }

    private function invalid(string $code, string $message): JsonResponse
    {
        return response()->json([
            'success' => false,
            'code' => $code,
            'message' => $message,
            'errors' => ['file' => [$message]],
        ], 422);
    }
}