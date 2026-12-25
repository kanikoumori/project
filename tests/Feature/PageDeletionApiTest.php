<?php

namespace Tests\Feature;

use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

class PageDeletionApiTest extends TestCase
{
    use RefreshDatabase;

    private const MAX = 9007199254740991;

    private function fixture(): array
    {
        $owner = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'Deletion test',
            'slug' => 'site-' . Str::uuid(),
            'status' => 'draft',
        ]);

        $home = $this->addPage($site, 'home', true);

        return [$owner, $site, $home];
    }

    private function addPage(
        Site $site,
        string $slug,
        bool $home = false
    ): Page {
        return $site->pages()->create([
            'title' => $slug,
            'slug' => $slug,
            'sort_order' => $site->pages()->count(),
            'is_home' => $home,
            'status' => 'draft',
        ]);
    }

    private function endpoint(Page $page): string
    {
        return "/pages/{$page->id}";
    }

    private function state(): array
    {
        $result = [];

        foreach ([
            'sites',
            'pages',
            'blocks',
            'page_histories',
            'page_publications',
            'form_submissions',
        ] as $table) {
            $result[$table] = DB::table($table)
                ->orderBy('id')
                ->get()
                ->map(fn ($row) => (array) $row)
                ->all();
        }

        return $result;
    }

    private function publication(
        Page $page,
        bool $stopped = false
    ): void {
        DB::table('page_publications')->insert([
            'site_id' => $page->site_id,
            'page_id' => $page->id,
            'published_slug' => $page->slug,
            'snapshot' => '{"marker":true}',
            'source_revision' => $page->revision,
            'publication_key' => (string) Str::uuid(),
            'published_at' => now()->subDay(),
            'unpublished_at' => $stopped ? now() : null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function relatedData(Page $page): void
    {
        DB::table('blocks')->insert([
            'page_id' => $page->id,
            'type' => 'text',
            'data' => '{"content":"Test"}',
            'sort_order' => 0,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('page_histories')->insert([
            'page_id' => $page->id,
            'version_number' => 1,
            'snapshot' => '[]',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        DB::table('form_submissions')->insert([
            'site_id' => $page->site_id,
            'page_id' => $page->id,
            'page_title' => $page->title,
            'form_key' => (string) Str::uuid(),
            'form_name' => 'Test form',
            'form_schema' => '{}',
            'answers' => '{"field":"preserve"}',
            'submitted_at' => now(),
        ]);
    }

    public function test_non_home_deletion(): void
    {
        [$owner, $site, $home] = $this->fixture();
        $page = $this->addPage($site, 'delete');

        [, , $otherHome] = $this->fixture();

        $before = $home->fresh()->getRawOriginal();
        $otherBefore = $otherHome->fresh()->getRawOriginal();

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($page), [
                'revision' => 0,
            ])
            ->assertOk()
            ->assertExactJson([
                'success' => true,
                'deleted_page_id' => $page->id,
                'home_page_id' => $home->id,
            ]);

        $this->assertModelMissing($page);
        $this->assertSame(
            $before,
            $home->fresh()->getRawOriginal()
        );
        $this->assertSame(
            $otherBefore,
            $otherHome->fresh()->getRawOriginal()
        );
    }

    public function test_last_page_deletion(): void
    {
        [$owner, $site, $home] = $this->fixture();

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertOk()
            ->assertExactJson([
                'success' => true,
                'deleted_page_id' => $home->id,
                'home_page_id' => null,
            ]);

        $this->assertSame(0, $site->pages()->count());
    }

    public function test_oldest_page_is_promoted(): void
    {
        [$owner, $site, $home] = $this->fixture();

        $newer = $this->addPage($site, 'newer');
        $older = $this->addPage($site, 'older');

        $newer->forceFill([
            'created_at' => '2026-01-02 00:00:00',
            'sort_order' => 0,
        ])->save();

        $older->forceFill([
            'created_at' => '2026-01-01 00:00:00',
            'sort_order' => 9,
            'revision' => 5,
        ])->save();

        $before = $newer->fresh()->getRawOriginal();

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertOk()
            ->assertExactJson([
                'success' => true,
                'deleted_page_id' => $home->id,
                'home_page_id' => $older->id,
            ]);

        $this->assertTrue($older->fresh()->is_home);
        $this->assertSame(6, $older->fresh()->revision);
        $this->assertSame(9, $older->fresh()->sort_order);
        $this->assertSame(
            $before,
            $newer->fresh()->getRawOriginal()
        );
    }

    public function test_same_date_uses_smallest_id(): void
    {
        [$owner, $site, $home] = $this->fixture();

        $first = $this->addPage($site, 'first');
        $second = $this->addPage($site, 'second');

        foreach ([$first, $second] as $page) {
            $page->forceFill([
                'created_at' => '2026-01-01 00:00:00',
            ])->save();
        }

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertOk()
            ->assertJsonPath('home_page_id', $first->id);

        $this->assertTrue($first->fresh()->is_home);
        $this->assertFalse($second->fresh()->is_home);
    }

    public function test_published_page_is_rejected(): void
    {
        [$owner, , $home] = $this->fixture();

        $this->publication($home);

        $before = $this->state();

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertStatus(409)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'PAGE_IS_PUBLISHED');

        $this->assertSame($before, $this->state());
    }

    public function test_related_data_is_handled_by_constraints(): void
    {
        [$owner, $site, $home] = $this->fixture();

        $page = $this->addPage($site, 'delete');

        $this->publication($page, true);
        $this->relatedData($page);

        $answer = (array) DB::table('form_submissions')
            ->where('page_id', $page->id)
            ->first();

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($page), [
                'revision' => 0,
            ])
            ->assertOk()
            ->assertJsonPath('home_page_id', $home->id);

        $this->assertModelMissing($page);

        foreach ([
            'blocks',
            'page_histories',
            'page_publications',
        ] as $table) {
            $this->assertDatabaseMissing($table, [
                'page_id' => $page->id,
            ]);
        }

        $answer['page_id'] = null;

        $this->assertSame(
            $answer,
            (array) DB::table('form_submissions')
                ->where('id', $answer['id'])
                ->first()
        );
    }

    public function test_stale_revision_is_rejected(): void
    {
        [$owner, , $home] = $this->fixture();

        $home->forceFill(['revision' => 2])->save();
        $this->publication($home);

        $before = $this->state();

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 1,
            ])
            ->assertStatus(409)
            ->assertJsonPath('code', 'REVISION_CONFLICT')
            ->assertJsonPath('current_revision', 2);

        $this->assertSame($before, $this->state());
    }

    public function test_target_revision_limit(): void
    {
        [$owner, , $home] = $this->fixture();

        $home->forceFill([
            'revision' => self::MAX,
        ])->save();

        $before = $this->state();

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => self::MAX - 1,
            ])
            ->assertStatus(409)
            ->assertJsonPath('code', 'REVISION_CONFLICT');

        $this->deleteJson($this->endpoint($home), [
            'revision' => self::MAX,
        ])
            ->assertStatus(409)
            ->assertJsonPath('code', 'REVISION_LIMIT_REACHED');

        $this->assertSame($before, $this->state());
    }

    public function test_successor_revision_limit(): void
    {
        [$owner, $site, $home] = $this->fixture();

        $next = $this->addPage($site, 'next');

        $next->forceFill([
            'revision' => self::MAX,
        ])->save();

        $before = $this->state();

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertStatus(409)
            ->assertJsonPath('code', 'REVISION_LIMIT_REACHED')
            ->assertJsonPath('page_id', $next->id)
            ->assertJsonPath('current_revision', self::MAX);

        $this->assertSame($before, $this->state());
    }

    public function test_successor_accepts_maximum_minus_one(): void
    {
        [$owner, $site, $home] = $this->fixture();

        $next = $this->addPage($site, 'next');

        $next->forceFill([
            'revision' => self::MAX - 1,
        ])->save();

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertOk();

        $this->assertTrue($next->fresh()->is_home);
        $this->assertSame(self::MAX, $next->fresh()->revision);
    }

    public function test_published_successor_snapshot_is_preserved(): void
    {
        [$owner, $site, $home] = $this->fixture();

        $next = $this->addPage($site, 'next');
        $this->publication($next);

        $before = $this->state()['page_publications'];

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertOk()
            ->assertJsonPath('home_page_id', $next->id);

        $this->assertTrue($next->fresh()->is_home);
        $this->assertSame(1, $next->fresh()->revision);

        $this->assertSame(
            $before,
            $this->state()['page_publications']
        );
    }

    public static function invalidPayloads(): array
    {
        return [
            'missing' => ['{}'],
            'null' => ['{"revision":null}'],
            'string' => ['{"revision":"0"}'],
            'boolean' => ['{"revision":false}'],
            'float' => ['{"revision":0.0}'],
            'negative' => ['{"revision":-1}'],
            'overflow' => ['{"revision":9007199254740992}'],
            'array' => ['{"revision":[]}'],
            'invalid JSON' => ['{"revision":'],
            'root array' => ['[0]'],
        ];
    }

    #[DataProvider('invalidPayloads')]
    public function test_invalid_payload(string $raw): void
    {
        [$owner, , $home] = $this->fixture();

        $before = $this->state();

        $this->actingAs($owner)->call(
            'DELETE',
            $this->endpoint($home),
            [],
            [],
            [],
            [
                'CONTENT_TYPE' => 'application/json',
                'HTTP_ACCEPT' => 'application/json',
            ],
            $raw
        )
            ->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_ERROR');

        $this->assertSame($before, $this->state());
    }

    public function test_query_revision_is_rejected(): void
    {
        [$owner, , $home] = $this->fixture();
        $before = $this->state();

        $this->actingAs($owner)
            ->deleteJson(
                $this->endpoint($home) . '?revision=0',
                []
            )
            ->assertStatus(422);

        $this->assertSame($before, $this->state());
    }

    public function test_unauthenticated(): void
    {
        [, , $home] = $this->fixture();
        $before = $this->state();

        $this->deleteJson($this->endpoint($home), [
            'revision' => 0,
        ])
            ->assertUnauthorized()
            ->assertJsonPath('code', 'UNAUTHENTICATED');

        $this->assertSame($before, $this->state());
    }

    public function test_non_owner(): void
    {
        [, , $home] = $this->fixture();
        $other = User::factory()->create();

        $before = $this->state();

        $this->actingAs($other)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertForbidden()
            ->assertJsonPath('code', 'FORBIDDEN');

        $this->assertSame($before, $this->state());
    }

    public function test_missing_page(): void
    {
        [$owner] = $this->fixture();
        $before = $this->state();

        $this->actingAs($owner)
            ->deleteJson('/pages/999999', [
                'revision' => 0,
            ])
            ->assertNotFound()
            ->assertJsonPath('code', 'NOT_FOUND');

        $this->assertSame($before, $this->state());
    }

    public function test_missing_home_fails_closed(): void
    {
        [$owner, , $home] = $this->fixture();

        $home->forceFill(['is_home' => false])->save();
        $before = $this->state();

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertStatus(500)
            ->assertJsonPath('code', 'INTERNAL_SERVER_ERROR');

        $this->assertSame($before, $this->state());
    }

    public function test_exception_after_delete_rolls_back(): void
    {
        [$owner, $site, $home] = $this->fixture();

        $this->addPage($site, 'next');
        $this->publication($home, true);
        $this->relatedData($home);

        $before = $this->state();
        $level = DB::transactionLevel();
        $observed = false;

        Event::listen(
            'eloquent.deleted: ' . Page::class,
            function (Page $page) use (&$observed): void {
                $observed = true;
                throw new RuntimeException('TEST_ROLLBACK');
            }
        );

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertStatus(500);

        $this->assertTrue($observed);
        $this->assertSame($before, $this->state());
        $this->assertSame($level, DB::transactionLevel());
    }

    public function test_successor_save_failure_rolls_back(): void
    {
        [$owner, $site, $home] = $this->fixture();

        $next = $this->addPage($site, 'next');
        $this->relatedData($home);

        $before = $this->state();

        Event::listen(
            'eloquent.saving: ' . Page::class,
            function (Page $page) use ($next) {
                if ($page->id === $next->id) {
                    return false;
                }

                return null;
            }
        );

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertStatus(500);

        $this->assertSame($before, $this->state());
    }

    public function test_delete_returns_false(): void
    {
        [$owner, , $home] = $this->fixture();

        $before = $this->state();

        Event::listen(
            'eloquent.deleting: ' . Page::class,
            fn (Page $page) => false
        );

        $this->actingAs($owner)
            ->deleteJson($this->endpoint($home), [
                'revision' => 0,
            ])
            ->assertStatus(500);

        $this->assertSame($before, $this->state());
    }
}
