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
                Schema::create('page_publications', function (Blueprint $table) {
                    $table->id();

                    $table->foreignId('site_id');
                    $table->foreignId('page_id');

                    $table->string('published_slug', 255);
                    $table->jsonb('snapshot');
                    $table->bigInteger('source_revision');
                    $table->uuid('publication_key');

                    $table->timestamp('published_at');
                    $table->timestamp('unpublished_at')->nullable();

                    $table->timestamp('created_at');
                    $table->timestamp('updated_at');

                    $table->unique(
                        'page_id',
                        'page_publications_page_id_unique'
                    );

                    $table->unique(
                        'publication_key',
                        'page_publications_publication_key_unique'
                    );

                    $table->foreign(
                        'site_id',
                        'page_publications_site_id_foreign'
                    )
                        ->references('id')
                        ->on('sites')
                        ->cascadeOnDelete();

                    $table->foreign(
                        ['site_id', 'page_id'],
                        'page_publications_site_page_foreign'
                    )
                        ->references(['site_id', 'id'])
                        ->on('pages')
                        ->cascadeOnDelete();
                });

                DB::statement('
                    ALTER TABLE page_publications
                    ADD CONSTRAINT page_publications_source_revision_check
                    CHECK (source_revision >= 0)
                ');

                DB::statement('
                    ALTER TABLE page_publications
                    ADD CONSTRAINT page_publications_timestamp_check
                    CHECK (
                        unpublished_at IS NULL
                        OR unpublished_at >= published_at
                    )
                ');
            } else {
                DB::statement('
                    CREATE TABLE page_publications (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        site_id BIGINT NOT NULL,
                        page_id BIGINT NOT NULL,
                        published_slug VARCHAR(255) NOT NULL,
                        snapshot TEXT NOT NULL,
                        source_revision BIGINT NOT NULL,
                        publication_key VARCHAR(36) NOT NULL,
                        published_at DATETIME NOT NULL,
                        unpublished_at DATETIME NULL,
                        created_at DATETIME NOT NULL,
                        updated_at DATETIME NOT NULL,

                        CONSTRAINT page_publications_page_id_unique
                            UNIQUE (page_id),

                        CONSTRAINT page_publications_publication_key_unique
                            UNIQUE (publication_key),

                        CONSTRAINT page_publications_site_id_foreign
                            FOREIGN KEY (site_id)
                            REFERENCES sites (id)
                            ON DELETE CASCADE,

                        CONSTRAINT page_publications_site_page_foreign
                            FOREIGN KEY (site_id, page_id)
                            REFERENCES pages (site_id, id)
                            ON DELETE CASCADE,

                        CONSTRAINT page_publications_source_revision_check
                            CHECK (source_revision >= 0),

                        CONSTRAINT page_publications_timestamp_check
                            CHECK (
                                unpublished_at IS NULL
                                OR unpublished_at >= published_at
                            )
                    )
                ');
            }

            DB::statement('
                CREATE UNIQUE INDEX page_publications_active_slug_unique
                ON page_publications (site_id, published_slug)
                WHERE unpublished_at IS NULL
            ');

            DB::statement('
                CREATE INDEX page_publications_site_id_index
                ON page_publications (site_id)
            ');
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
            Schema::dropIfExists('page_publications');
        });
    }
};
