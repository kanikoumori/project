<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $driver = DB::connection()->getDriverName();

        if (!in_array($driver, ['pgsql', 'sqlite'], true)) {
            throw new \RuntimeException(
                "Unsupported database driver: {$driver}"
            );
        }

        DB::transaction(function () use ($driver) {
            if ($driver === 'pgsql') {
                DB::statement(
                    'LOCK TABLE pages IN SHARE ROW EXCLUSIVE MODE'
                );
            }

            DB::statement('
                WITH ranked_pages AS (
                    SELECT
                        id,
                        ROW_NUMBER() OVER (
                            PARTITION BY site_id
                            ORDER BY
                                CASE
                                    WHEN is_home THEN 0
                                    ELSE 1
                                END ASC,
                                CASE
                                    WHEN created_at IS NULL THEN 1
                                    ELSE 0
                                END ASC,
                                created_at ASC,
                                id ASC
                        ) AS home_rank
                    FROM pages
                )
                UPDATE pages
                SET is_home = CASE
                    WHEN id IN (
                        SELECT id
                        FROM ranked_pages
                        WHERE home_rank = 1
                    )
                    THEN TRUE
                    ELSE FALSE
                END
                WHERE
                    (
                        is_home = FALSE
                        AND id IN (
                            SELECT id
                            FROM ranked_pages
                            WHERE home_rank = 1
                        )
                    )
                    OR
                    (
                        is_home = TRUE
                        AND id IN (
                            SELECT id
                            FROM ranked_pages
                            WHERE home_rank > 1
                        )
                    )
            ');
        });
    }

    public function down(): void
    {
        // データ正常化は不可逆のため、
        // 元の状態への復元にはバックアップを使用する。
    }
};
