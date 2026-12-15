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
            throw new RuntimeException(
                'Unsupported database driver: '.$driver
            );
        }

        DB::transaction(function () use ($driver): void {
            if ($driver === 'pgsql') {
                Schema::create('images', function (Blueprint $table) {
                    $table->id();
                    $table->foreignId('site_id');
                    $table->string('filename', 255);
                    $table->string('mime_type', 100);
                    $table->bigInteger('file_size');
                    $table->binary('binary_data');
                    $table->timestamp('created_at');

                    $table->foreign(
                        'site_id',
                        'images_site_id_foreign'
                    )->references('id')
                        ->on('sites')
                        ->cascadeOnDelete();
                });

                DB::statement(
                    'ALTER TABLE images
                     ADD CONSTRAINT images_file_size_check
                     CHECK (file_size BETWEEN 1 AND 5242880)'
                );

                DB::statement(
                    "ALTER TABLE images
                     ADD CONSTRAINT images_mime_type_check
                     CHECK (mime_type IN (
                         'image/jpeg',
                         'image/png',
                         'image/gif',
                         'image/webp'
                     ))"
                );

                DB::statement(
                    'ALTER TABLE images
                     ADD CONSTRAINT images_binary_size_check
                     CHECK (
                         octet_length(binary_data) = file_size
                     )'
                );
            } else {
                DB::statement(
                    "CREATE TABLE images (
                        id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
                        site_id BIGINT NOT NULL,
                        filename VARCHAR(255) NOT NULL,
                        mime_type VARCHAR(100) NOT NULL,
                        file_size BIGINT NOT NULL,
                        binary_data BLOB NOT NULL,
                        created_at DATETIME NOT NULL,

                        CONSTRAINT images_site_id_foreign
                            FOREIGN KEY (site_id)
                            REFERENCES sites(id)
                            ON DELETE CASCADE,

                        CONSTRAINT images_file_size_check
                            CHECK (
                                typeof(file_size) = 'integer'
                                AND file_size BETWEEN 1 AND 5242880
                            ),

                        CONSTRAINT images_mime_type_check
                            CHECK (mime_type IN (
                                'image/jpeg',
                                'image/png',
                                'image/gif',
                                'image/webp'
                            )),

                        CONSTRAINT images_binary_size_check
                            CHECK (
                                typeof(binary_data) = 'blob'
                                AND length(binary_data) = file_size
                            )
                    )"
                );
            }

            DB::statement(
                'CREATE INDEX images_site_id_index
                 ON images (site_id)'
            );
        });
    }

    public function down(): void
    {
        DB::transaction(function (): void {
            Schema::dropIfExists('images');
        });
    }
};
