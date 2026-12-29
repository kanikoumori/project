<?php

declare(strict_types=1);

namespace App\Services;

use Illuminate\Support\Facades\DB;
use PDO;
use RuntimeException;

class ImageBinaryStorage
{
    public function insert(
        int $siteId,
        string $filename,
        string $mime,
        string $bytes
    ): int {
        $db = DB::connection();
        $pdo = $db->getPdo();
        $driver = $db->getDriverName();
        $createdAt = now()->format('Y-m-d H:i:s');

        if ($driver === 'pgsql') {
            $stmt = $pdo->prepare(
                "INSERT INTO images
                    (site_id, filename, mime_type, file_size, binary_data, created_at)
                 VALUES (?, ?, ?, ?, decode(?, 'hex'), ?)
                 RETURNING id"
            );

            $stmt->execute([
                $siteId,
                $filename,
                $mime,
                strlen($bytes),
                bin2hex($bytes),
                $createdAt,
            ]);

            $id = (int) $stmt->fetchColumn();
        } elseif ($driver === 'sqlite') {
            $stmt = $pdo->prepare(
                'INSERT INTO images
                    (site_id, filename, mime_type, file_size, binary_data, created_at)
                 VALUES (?, ?, ?, ?, ?, ?)'
            );

            $stmt->bindValue(1, $siteId, PDO::PARAM_INT);
            $stmt->bindValue(2, $filename, PDO::PARAM_STR);
            $stmt->bindValue(3, $mime, PDO::PARAM_STR);
            $stmt->bindValue(4, strlen($bytes), PDO::PARAM_INT);
            $stmt->bindValue(5, $bytes, PDO::PARAM_LOB);
            $stmt->bindValue(6, $createdAt, PDO::PARAM_STR);
            $stmt->execute();

            $id = (int) $pdo->lastInsertId();
        } else {
            throw new RuntimeException('Unsupported image database driver.');
        }

        if ($id <= 0) {
            throw new RuntimeException('Image insert failed.');
        }

        return $id;
    }

    public function read(int $imageId, int $siteId): ?string
    {
        $db = DB::connection();
        $driver = $db->getDriverName();

        $expression = match ($driver) {
            'pgsql' => "encode(binary_data, 'hex')",
            'sqlite' => 'binary_data',
            default => throw new RuntimeException(
                'Unsupported image database driver.'
            ),
        };

        $stmt = $db->getPdo()->prepare(
            "SELECT {$expression} FROM images WHERE id = ? AND site_id = ?"
        );

        $stmt->execute([$imageId, $siteId]);

        $value = $stmt->fetchColumn();

        if ($value === false) {
            return null;
        }

        if ($driver === 'pgsql') {
            $bytes = hex2bin($value);
        } elseif (is_resource($value)) {
            try {
                $bytes = stream_get_contents($value);
            } finally {
                fclose($value);
            }
        } else {
            $bytes = $value;
        }

        if (!is_string($bytes)) {
            throw new RuntimeException('Invalid stored image bytes.');
        }

        return $bytes;
    }
}