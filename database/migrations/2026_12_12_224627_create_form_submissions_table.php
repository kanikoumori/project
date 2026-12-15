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

        if (! in_array($driver, ['pgsql', 'sqlite'], true)) {
            throw new RuntimeException(
                'Unsupported database driver: '.$driver
            );
        }

        DB::transaction(function () use ($driver): void {
            if ($driver === 'pgsql') {
                Schema::create('form_submissions', function (Blueprint $table): void {
                    $table->id();
                    $table->foreignId('site_id');
                    $table->foreignId('page_id')->nullable();
                    $table->string('page_title', 255);
                    $table->uuid('form_key');
                    $table->string('form_name', 255);
                    $table->jsonb('form_schema');
                    $table->jsonb('answers');
                    $table->timestamp('submitted_at');

                    $table->foreign('site_id', 'form_submissions_site_id_foreign')
                        ->references('id')
                        ->on('sites')
                        ->cascadeOnDelete();

                    $table->foreign('page_id', 'form_submissions_page_id_foreign')
                        ->references('id')
                        ->on('pages')
                        ->nullOnDelete();
                });

                DB::statement("
                    ALTER TABLE form_submissions
                    ADD CONSTRAINT form_submissions_schema_json_check
                    CHECK (
                        jsonb_typeof(form_schema)
                        IN ('object', 'array')
                    )
                ");

                DB::statement("
                    ALTER TABLE form_submissions
                    ADD CONSTRAINT form_submissions_answers_json_check
                    CHECK (
                        jsonb_typeof(answers)
                        IN ('object', 'array')
                    )
                ");
            } else {
                DB::statement("
                    CREATE TABLE form_submissions (
                        id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
                        site_id BIGINT NOT NULL,
                        page_id BIGINT NULL,
                        page_title VARCHAR(255) NOT NULL,
                        form_key VARCHAR(36) NOT NULL,
                        form_name VARCHAR(255) NOT NULL,
                        form_schema TEXT NOT NULL,
                        answers TEXT NOT NULL,
                        submitted_at DATETIME NOT NULL,

                        CONSTRAINT form_submissions_site_id_foreign
                            FOREIGN KEY (site_id)
                            REFERENCES sites(id)
                            ON DELETE CASCADE,

                        CONSTRAINT form_submissions_page_id_foreign
                            FOREIGN KEY (page_id)
                            REFERENCES pages(id)
                            ON DELETE SET NULL,

                        CONSTRAINT form_submissions_schema_json_check
                            CHECK (
                                CASE
                                    WHEN typeof(form_schema) = 'text'
                                         AND json_valid(form_schema) = 1
                                    THEN json_type(form_schema)
                                         IN ('object', 'array')
                                    ELSE 0
                                END
                            ),

                        CONSTRAINT form_submissions_answers_json_check
                            CHECK (
                                CASE
                                    WHEN typeof(answers) = 'text'
                                         AND json_valid(answers) = 1
                                    THEN json_type(answers)
                                         IN ('object', 'array')
                                    ELSE 0
                                END
                            )
                    )
                ");
            }

            Schema::table('form_submissions', function (Blueprint $table): void {
                $table->index(
                    ['site_id', 'submitted_at'],
                    'form_submissions_site_submitted_index'
                );

                $table->index(
                    ['site_id', 'form_key', 'submitted_at'],
                    'form_submissions_site_form_submitted_index'
                );

                $table->index(
                    'page_id',
                    'form_submissions_page_id_index'
                );
            });
        });
    }

    public function down(): void
    {
        DB::transaction(function (): void {
            Schema::dropIfExists('form_submissions');
        });
    }
};
