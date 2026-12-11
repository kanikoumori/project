<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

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
                CREATE UNIQUE INDEX pages_one_home_per_site
                ON pages (site_id)
                WHERE is_home = TRUE
            ');

            Schema::table('pages', function (Blueprint $table) {
                $table->unique(
                    ['site_id', 'id'],
                    'pages_site_id_id_unique'
                );
            });
        });
    }

    public function down(): void
    {
        $driver = DB::connection()->getDriverName();

        if (!in_array($driver, ['pgsql', 'sqlite'], true)) {
            throw new \RuntimeException(
                "Unsupported database driver: {$driver}"
            );
        }

        DB::transaction(function () {
            Schema::table('pages', function (Blueprint $table) {
                $table->dropUnique('pages_site_id_id_unique');
            });

            DB::statement(
                'DROP INDEX pages_one_home_per_site'
            );
        });
    }
};
