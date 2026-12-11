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

        if ($driver === 'pgsql') {
            Schema::table('pages', function (Blueprint $table) {
                $table->bigInteger('revision')->default(0);
            });

            DB::statement('
                ALTER TABLE pages
                ADD CONSTRAINT pages_revision_non_negative
                CHECK (revision >= 0)
            ');

        } elseif ($driver === 'sqlite') {
            DB::statement('
                ALTER TABLE pages
                ADD COLUMN revision BIGINT NOT NULL DEFAULT 0
                CONSTRAINT pages_revision_non_negative
                CHECK (revision >= 0)
            ');

        } else {
            throw new \RuntimeException(
                "Unsupported database driver: {$driver}"
            );
        }
    }

    public function down(): void
    {
        $driver = DB::connection()->getDriverName();

        if ($driver === 'pgsql') {
            DB::statement('
                ALTER TABLE pages
                DROP CONSTRAINT pages_revision_non_negative
            ');
        } elseif ($driver !== 'sqlite') {
            throw new \RuntimeException(
                "Unsupported database driver: {$driver}"
            );
        }

        Schema::table('pages', function (Blueprint $table) {
            $table->dropColumn('revision');
        });
    }
};
