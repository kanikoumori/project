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

class PageUpdateApiTest extends TestCase
{
    use RefreshDatabase;

    private const MAX = 9007199254740991;

    private function fixture(): array
    {
        $owner = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'Update test',
            'slug' => 'site-' . Str::uuid(),
            'status' => 'draft',
        ]);

        $page = $site->pages()->create([
            'title' => 'Original',
            'slug' => 'original',
            'sort_order' => 0,
            'is_home' => true,
            'status' => 'draft',
        ]);

        return [$owner, $site, $page];
    }

    private function endpoint(Page $page): string
    {
        return "/pages/{$page->id}";
    }

    private function state(): array
    {
        $result = [];

        foreach (['pages', 'page_publications'] as $table) {
            $result[$table] = DB::table($table)
                ->orderBy('id')
                ->get()
                ->map(fn ($row) => (array) $row)
                ->all();
        }

        return $result;
    }

    public function test_update_success(): void
    {
        [$owner, , $page] = $this->fixture();

        $this->actingAs($owner)
            ->putJson($this->endpoint($page), [
                'revision' => 0,
                'title' => 'Updated',
                'slug' => 'updated',
                'sort_order' => 3,
            ])
            ->assertOk()
            ->assertJsonPath('id', $page->id)
            ->assertJsonPath('revision', 1)
            ->assertJsonPath('title', 'Updated')
            ->assertJsonPath('slug', 'updated')
            ->assertJsonPath('sort_order', 3)
            ->assertJsonPath('is_home', true);

        $this->assertSame(1, $page->fresh()->revision);
        $this->assertSame('Updated', $page->fresh()->title);
        $this->assertSame('updated', $page->fresh()->slug);
    }

    public function test_stale_revision(): void
    {
        [$owner, , $page] = $this->fixture();

        $page->forceFill(['revision' => 2])->save();
        $before = $this->state();

        $this->actingAs($owner)
            ->putJson($this->endpoint($page), [
                'revision' => 1,
                'title' => 'Rejected',
            ])
            ->assertStatus(409)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'REVISION_CONFLICT')
            ->assertJsonPath('current_revision', 2);

        $this->assertSame($before, $this->state());
    }

    public function test_revision_limit(): void
    {
        [$owner, , $page] = $this->fixture();

        $page->forceFill([
            'revision' => self::MAX - 1,
        ])->save();

        $this->actingAs($owner)
            ->putJson($this->endpoint($page), [
                'revision' => self::MAX - 1,
                'title' => 'Boundary',
            ])
            ->assertOk()
            ->assertJsonPath('revision', self::MAX);

        $before = $this->state();

        $this->putJson($this->endpoint($page), [
            'revision' => self::MAX,
            'title' => 'Rejected',
        ])
            ->assertStatus(409)
            ->assertJsonPath('code', 'REVISION_LIMIT_REACHED')
            ->assertJsonPath('current_revision', self::MAX);

        $this->assertSame($before, $this->state());
    }

    public function test_conflict_takes_priority_over_limit(): void
    {
        [$owner, , $page] = $this->fixture();

        $page->forceFill(['revision' => self::MAX])->save();
        $before = $this->state();

        $this->actingAs($owner)
            ->putJson($this->endpoint($page), [
                'revision' => self::MAX - 1,
            ])
            ->assertStatus(409)
            ->assertJsonPath('code', 'REVISION_CONFLICT');

        $this->assertSame($before, $this->state());
    }

    public static function invalidPayloads(): array
    {
        return [
            'missing revision' => ['{}'],
            'null revision' => ['{"revision":null}'],
            'string revision' => ['{"revision":"0"}'],
            'boolean revision' => ['{"revision":false}'],
            'float revision' => ['{"revision":0.0}'],
            'negative revision' => ['{"revision":-1}'],
            'revision overflow' => [
                '{"revision":9007199254740992}'
            ],
            'array revision' => ['{"revision":[]}'],
            'invalid JSON' => ['{"revision":'],
            'root array' => ['[0]'],
            'empty title' => ['{"revision":0,"title":""}'],
            'invalid title' => ['{"revision":0,"title":1}'],
            'empty slug' => ['{"revision":0,"slug":""}'],
            'invalid slug' => ['{"revision":0,"slug":[]}'],
            'sort string' => [
                '{"revision":0,"sort_order":"1"}'
            ],
            'sort float' => [
                '{"revision":0,"sort_order":1.0}'
            ],
            'sort overflow' => [
                '{"revision":0,"sort_order":2147483648}'
            ],
            'sort underflow' => [
                '{"revision":0,"sort_order":-2147483649}'
            ],
            'home mutation' => [
                '{"revision":0,"is_home":false}'
            ],
            'home null' => [
                '{"revision":0,"is_home":null}'
            ],
            'status mutation' => [
                '{"revision":0,"status":"published"}'
            ],
            'status null' => [
                '{"revision":0,"status":null}'
            ],
            'site mutation' => [
                '{"revision":0,"site_id":999}'
            ],
            'site null' => [
                '{"revision":0,"site_id":null}'
            ],
        ];
    }

    #[DataProvider('invalidPayloads')]
    public function test_invalid_payload(string $raw): void
    {
        [$owner, , $page] = $this->fixture();

        $before = $this->state();

        $this->actingAs($owner)->call(
            'PUT',
            $this->endpoint($page),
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
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'VALIDATION_ERROR');

        $this->assertSame($before, $this->state());
    }

    public function test_query_revision_is_not_accepted(): void
    {
        [$owner, , $page] = $this->fixture();

        $before = $this->state();

        $this->actingAs($owner)
            ->putJson(
                $this->endpoint($page) . '?revision=0',
                ['title' => 'Rejected']
            )
            ->assertStatus(422);

        $this->assertSame($before, $this->state());
    }

    public function test_unauthenticated_request(): void
    {
        [, , $page] = $this->fixture();
        $before = $this->state();

        $this->putJson($this->endpoint($page), [
            'revision' => 0,
        ])
            ->assertUnauthorized()
            ->assertJsonPath('success', false);

        $this->assertSame($before, $this->state());
    }

    public function test_non_owner_request(): void
    {
        [, , $page] = $this->fixture();
        $other = User::factory()->create();
        $before = $this->state();

        $this->actingAs($other)
            ->putJson($this->endpoint($page), [
                'revision' => 0,
            ])
            ->assertForbidden()
            ->assertJsonPath('success', false);

        $this->assertSame($before, $this->state());
    }

    public function test_missing_page(): void
    {
        [$owner] = $this->fixture();
        $before = $this->state();

        $this->actingAs($owner)
            ->putJson('/pages/999999', ['revision' => 0])
            ->assertNotFound()
            ->assertJsonPath('success', false);

        $this->assertSame($before, $this->state());
    }

    public function test_duplicate_slug(): void
    {
        [$owner, $site, $page] = $this->fixture();

        $site->pages()->create([
            'title' => 'Second',
            'slug' => 'duplicate',
            'sort_order' => 1,
            'is_home' => false,
            'status' => 'draft',
        ]);

        $before = $this->state();

        $this->actingAs($owner)
            ->putJson($this->endpoint($page), [
                'revision' => 0,
                'slug' => 'duplicate',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors('slug');

        $this->assertSame($before, $this->state());
    }

    public function test_other_site_slug_is_allowed(): void
    {
        [$owner, , $page] = $this->fixture();
        [, , $other] = $this->fixture();

        $other->forceFill(['slug' => 'shared'])->save();
        $before = $other->fresh()->getRawOriginal();

        $this->actingAs($owner)
            ->putJson($this->endpoint($page), [
                'revision' => 0,
                'slug' => 'shared',
            ])
            ->assertOk()
            ->assertJsonPath('revision', 1);

        $this->assertSame(
            $before,
            $other->fresh()->getRawOriginal()
        );
    }

    public function test_publication_is_preserved(): void
    {
        [$owner, $site, $page] = $this->fixture();

        DB::table('page_publications')->insert([
            'site_id' => $site->id,
            'page_id' => $page->id,
            'published_slug' => 'public-original',
            'snapshot' => '{"marker":true}',
            'source_revision' => 0,
            'publication_key' => (string) Str::uuid(),
            'published_at' => now(),
            'unpublished_at' => null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $before = $this->state()['page_publications'];

        $this->actingAs($owner)
            ->putJson($this->endpoint($page), [
                'revision' => 0,
                'title' => 'Edited',
                'slug' => 'edited',
            ])
            ->assertOk()
            ->assertJsonPath('revision', 1);

        $this->assertSame(
            $before,
            $this->state()['page_publications']
        );
    }

    public function test_revision_only_and_same_value(): void
    {
        [$owner, , $page] = $this->fixture();

        $this->actingAs($owner)
            ->putJson($this->endpoint($page), [
                'revision' => 0,
            ])
            ->assertOk()
            ->assertJsonPath('revision', 1);

        $this->putJson($this->endpoint($page), [
            'revision' => 1,
            'title' => 'Original',
        ])
            ->assertOk()
            ->assertJsonPath('revision', 2);
    }

    public function test_exception_rolls_back_update(): void
    {
        [$owner, , $page] = $this->fixture();

        $before = $this->state();
        $level = DB::transactionLevel();
        $observed = false;

        Event::listen(
            'eloquent.updated: ' . Page::class,
            function (Page $updated) use (&$observed): void {
                $observed = true;
                throw new RuntimeException('TEST_ROLLBACK');
            }
        );

        $this->actingAs($owner)
            ->putJson($this->endpoint($page), [
                'revision' => 0,
                'title' => 'Rollback',
            ])
            ->assertStatus(500)
            ->assertJsonPath('success', false);

        $this->assertTrue($observed);
        $this->assertSame($before, $this->state());
        $this->assertSame($level, DB::transactionLevel());
    }
}
