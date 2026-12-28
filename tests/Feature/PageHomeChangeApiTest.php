<?php

namespace Tests\Feature;

use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use App\Services\PageHomeService;
use Illuminate\Foundation\Http\Middleware\ValidateCsrfToken;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

class PageHomeChangeApiTest extends TestCase
{
    use RefreshDatabase;

    private const MAX = 9007199254740991;

    private function site(User $owner): Site
    {
        return Site::create([
            'user_id' => $owner->id,
            'title' => 'Home API Test',
            'slug' => 'site-' . Str::uuid(),
            'status' => 'draft',
        ]);
    }

    private function page(
        User $owner,
        Site $site,
        string $slug
    ): Page {
        return app(PageHomeService::class)->createPage(
            $owner,
            $site,
            ['title' => $slug, 'slug' => $slug]
        );
    }

    private function fixture(): array
    {
        $owner = User::factory()->create();
        $site = $this->site($owner);

        $old = $this->page($owner, $site, 'old');
        $new = $this->page($owner, $site, 'new');

        return [$owner, $site, $old, $new];
    }

    private function endpoint(Page $page): string
    {
        return "/pages/{$page->id}/home";
    }

    private function payload(
        Page $old,
        Page $new
    ): array {
        return [
            'revision' => $new->revision,
            'expected_home_page_id' => $old->id,
            'expected_home_revision' => $old->revision,
        ];
    }

    private function state(): array
    {
        $result = [];

        foreach (['pages', 'page_publications', 'sites'] as $table) {
            $result[$table] = DB::table($table)
                ->orderBy('id')
                ->get()
                ->map(fn ($row) => (array) $row)
                ->all();
        }

        return $result;
    }

    private function revision(Page $page, int $value): void
    {
        $page->revision = $value;
        $this->assertTrue($page->save());
    }

    private function publication(
        Page $page,
        bool $published,
        int $sourceRevision = 0
    ): void {
        DB::table('page_publications')->insert([
            'site_id' => $page->site_id,
            'page_id' => $page->id,
            'published_slug' => 'public-' . $page->slug,
            'snapshot' => '{"marker":true,"blocks":[]}',
            'source_revision' => $sourceRevision,
            'publication_key' => (string) Str::uuid(),
            'published_at' => now(),
            'unpublished_at' => $published ? null : now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function enableCsrfVerification(): void
    {
        $this->app->bind(
            ValidateCsrfToken::class,
            fn ($app) =>
                new class($app, $app['encrypter'])
                    extends ValidateCsrfToken
                {
                    protected function runningUnitTests(): bool
                    {
                        return false;
                    }
                }
        );
    }

    public function test_changes_home_and_returns_consistent_list(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $third = $this->page($owner, $site, 'third');
        $third->sort_order = -1;
        $third->save();

        $otherSite = $this->site($owner);
        $otherHome = $this->page($owner, $otherSite, 'other');

        $this->revision($old, 5);
        $this->revision($new, 8);

        $thirdBefore = $third->fresh()->getRawOriginal();
        $otherBefore = $otherHome->fresh()->getRawOriginal();
        $sitesBefore = $this->state()['sites'];

        $response = $this->actingAs($owner)->patchJson(
            $this->endpoint($new),
            $this->payload($old, $new)
        )
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('changed', true)
            ->assertJsonPath('home_page_id', $new->id)
            ->assertJsonPath('home_page_revision', 9)
            ->assertJsonPath('previous_home_page_id', $old->id)
            ->assertJsonPath('previous_home_revision', 6)
            ->assertJsonPath('home_page.id', $new->id)
            ->assertJsonPath('home_page.is_home', true)
            ->assertJsonPath('home_page.revision', 9)
            ->assertJsonPath(
                'home_page.publication.status',
                'never_published'
            )
            ->assertJsonCount(3, 'pages');

        $pages = $response->json('pages');

        $this->assertSame(
            [$third->id, $old->id, $new->id],
            array_column($pages, 'id')
        );

        $this->assertSame(
            $response->json('home_page'),
            $pages[2]
        );

        $this->assertFalse($old->fresh()->is_home);
        $this->assertTrue($new->fresh()->is_home);
        $this->assertSame(6, $old->fresh()->revision);
        $this->assertSame(9, $new->fresh()->revision);

        $this->assertSame(
            $thirdBefore,
            $third->fresh()->getRawOriginal()
        );

        $this->assertSame(
            $otherBefore,
            $otherHome->fresh()->getRawOriginal()
        );

        $this->assertSame(
            $sitesBefore,
            $this->state()['sites']
        );
    }

    public function test_same_home_is_noop(): void
    {
        [$owner, , $old] = $this->fixture();
        $before = $this->state();

        $this->actingAs($owner)->patchJson(
            $this->endpoint($old),
            $this->payload($old, $old)
        )
            ->assertOk()
            ->assertJsonPath('changed', false)
            ->assertJsonPath('home_page_id', $old->id)
            ->assertJsonPath('previous_home_page_id', $old->id)
            ->assertJsonPath('home_page_revision', 0)
            ->assertJsonPath('previous_home_revision', 0);

        $this->assertSame($before, $this->state());
    }

    public static function conflicts(): array
    {
        return [
            'target revision' => ['target'],
            'home revision' => ['home'],
            'home id' => ['id'],
            'same home stale revision' => ['same'],
            'conflict before limit' => ['limit'],
        ];
    }

    #[DataProvider('conflicts')]
    public function test_revision_conflict(string $kind): void
    {
        [$owner, , $old, $new] = $this->fixture();

        $target = $kind === 'same' ? $old : $new;
        $payload = $this->payload($old, $target);

        $conflicted = $target;

        switch ($kind) {
            case 'target':
                $this->revision($new, 3);
                break;
            case 'home':
                $this->revision($old, 4);
                $conflicted = $old;
                break;
            case 'id':
                $payload['expected_home_page_id'] = $new->id;
                $conflicted = $old;
                break;
            case 'same':
                $this->revision($old, 2);
                break;
            case 'limit':
                $this->revision($new, self::MAX);
                break;
        }

        $before = $this->state();

        $this->actingAs($owner)->patchJson(
            $this->endpoint($target),
            $payload
        )
            ->assertStatus(409)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'REVISION_CONFLICT')
            ->assertJsonPath('page_id', $conflicted->id)
            ->assertJsonPath(
                'current_revision',
                $conflicted->revision
            )
            ->assertJsonPath('current_home_page_id', $old->id)
            ->assertJsonPath('current_home_revision', $old->revision)
            ->assertJsonPath('target_page_id', $target->id)
            ->assertJsonPath('target_revision', $target->revision);

        $this->assertSame($before, $this->state());
    }

    public static function revisionLimits(): array
    {
        return [
            'old home limit' => [true],
            'new home limit' => [false],
        ];
    }

    #[DataProvider('revisionLimits')]
    public function test_revision_limit(bool $oldLimit): void
    {
        [$owner, , $old, $new] = $this->fixture();

        $limited = $oldLimit ? $old : $new;
        $this->revision($limited, self::MAX);

        $before = $this->state();

        $this->actingAs($owner)->patchJson(
            $this->endpoint($new),
            $this->payload($old, $new)
        )
            ->assertStatus(409)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'REVISION_LIMIT_REACHED')
            ->assertJsonPath('page_id', $limited->id)
            ->assertJsonPath('current_revision', self::MAX);

        $this->assertSame($before, $this->state());
    }

    public function test_same_home_at_limit_is_noop(): void
    {
        [$owner, , $old] = $this->fixture();
        $this->revision($old, self::MAX);

        $before = $this->state();

        $this->actingAs($owner)->patchJson(
            $this->endpoint($old),
            $this->payload($old, $old)
        )
            ->assertOk()
            ->assertJsonPath('changed', false)
            ->assertJsonPath('home_page_revision', self::MAX)
            ->assertJsonPath('previous_home_revision', self::MAX);

        $this->assertSame($before, $this->state());
    }

    public function test_maximum_revision_can_be_reached(): void
    {
        [$owner, , $old, $new] = $this->fixture();

        $this->revision($old, self::MAX - 1);
        $this->revision($new, self::MAX - 1);

        $this->actingAs($owner)->patchJson(
            $this->endpoint($new),
            $this->payload($old, $new)
        )
            ->assertOk()
            ->assertJsonPath('home_page_revision', self::MAX)
            ->assertJsonPath('previous_home_revision', self::MAX);

        $this->assertSame(self::MAX, $old->fresh()->revision);
        $this->assertSame(self::MAX, $new->fresh()->revision);
    }

    public static function invalidPayloads(): array
    {
        $cases = [];

        $fields = [
            'revision',
            'expected_home_page_id',
            'expected_home_revision',
        ];

        foreach ($fields as $field) {
            $invalidValues = [
                'null' => null,
                'string' => '1',
                'boolean' => true,
                'float' => 1.0,
                'negative' => -1,
                'overflow' => 9007199254740992,
                'array' => [],
                'object' => new \stdClass(),
            ];

            foreach ($invalidValues as $name => $value) {
                $cases["{$field}: {$name}"] = [
                    $field, $value, false
                ];
            }

            $cases["{$field}: missing"] = [
                $field, null, true
            ];
        }

        $cases['zero home id'] = [
            'expected_home_page_id', 0, false
        ];

        $cases['direct is_home'] = ['is_home', true, false];
        $cases['direct site_id'] = ['site_id', 999, false];
        $cases['direct status'] = ['status', 'draft', false];

        return $cases;
    }

    #[DataProvider('invalidPayloads')]
    public function test_invalid_payload(
        string $field,
        mixed $value,
        bool $remove
    ): void {
        [$owner, , $old, $new] = $this->fixture();
        $payload = $this->payload($old, $new);

        if ($remove) {
            unset($payload[$field]);
        } else {
            $payload[$field] = $value;
        }

        $before = $this->state();

        $this->actingAs($owner)->call(
            'PATCH',
            $this->endpoint($new),
            [],
            [],
            [],
            [
                'CONTENT_TYPE' => 'application/json',
                'HTTP_ACCEPT' => 'application/json',
            ],
            json_encode(
                $payload,
                JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION
            )
        )
            ->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'VALIDATION_ERROR');

        $this->assertSame($before, $this->state());
    }

    public static function invalidBodies(): array
    {
        return [
            'malformed JSON' => ['{"revision":'],
            'root array' => ['[]'],
            'root null' => ['null'],
            'root number' => ['1'],
            'empty body' => [''],
        ];
    }

    #[DataProvider('invalidBodies')]
    public function test_invalid_json_body(string $body): void
    {
        [$owner, , , $new] = $this->fixture();
        $before = $this->state();

        $this->actingAs($owner)->call(
            'PATCH',
            $this->endpoint($new),
            [],
            [],
            [],
            [
                'CONTENT_TYPE' => 'application/json',
                'HTTP_ACCEPT' => 'application/json',
            ],
            $body
        )
            ->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_ERROR');

        $this->assertSame($before, $this->state());
    }

    public function test_query_parameters_do_not_replace_json(): void
    {
        [$owner, , $old, $new] = $this->fixture();
        $before = $this->state();

        $this->actingAs($owner)->patchJson(
            $this->endpoint($new) . '?' .
                http_build_query($this->payload($old, $new)),
            []
        )
            ->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_ERROR');

        $this->assertSame($before, $this->state());
    }

    public function test_non_json_request_is_rejected(): void
    {
        [$owner, , $old, $new] = $this->fixture();
        $before = $this->state();

        $this->actingAs($owner)->patch(
            $this->endpoint($new),
            $this->payload($old, $new)
        )
            ->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_ERROR');

        $this->assertSame($before, $this->state());
    }

    public function test_unauthenticated_request(): void
    {
        [, , $old, $new] = $this->fixture();
        $before = $this->state();

        $this->patchJson(
            $this->endpoint($new),
            $this->payload($old, $new)
        )
            ->assertStatus(401)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'UNAUTHENTICATED');

        $this->assertSame($before, $this->state());
    }

    public function test_non_owner_request(): void
    {
        [, , $old, $new] = $this->fixture();
        $other = User::factory()->create();
        $before = $this->state();

        $this->actingAs($other)->patchJson(
            $this->endpoint($new),
            $this->payload($old, $new)
        )
            ->assertStatus(403)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'FORBIDDEN');

        $this->assertSame($before, $this->state());
    }

    public function test_missing_page(): void
    {
        [$owner, , $old, $new] = $this->fixture();
        $before = $this->state();

        $this->actingAs($owner)->patchJson(
            '/pages/999999/home',
            $this->payload($old, $new)
        )
            ->assertStatus(404)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'NOT_FOUND');

        $this->assertSame($before, $this->state());
    }

    public function test_csrf_missing_token_is_rejected(): void
    {
        [$owner, , $old, $new] = $this->fixture();
        $before = $this->state();

        $this->enableCsrfVerification();

        $this->actingAs($owner)->patchJson(
            $this->endpoint($new),
            $this->payload($old, $new)
        )
            ->assertStatus(419)
            ->assertJsonPath('code', 'CSRF_TOKEN_MISMATCH');

        $this->assertSame($before, $this->state());
    }

    public function test_csrf_valid_token_is_accepted(): void
    {
        [$owner, , $old, $new] = $this->fixture();
        $this->enableCsrfVerification();

        $token = Str::random(40);

        $this->actingAs($owner)
            ->withSession(['_token' => $token])
            ->patchJson(
                $this->endpoint($new),
                $this->payload($old, $new),
                ['X-CSRF-TOKEN' => $token]
            )
            ->assertOk()
            ->assertJsonPath('home_page_id', $new->id);
    }

    public function test_publication_snapshots_are_preserved(): void
    {
        [$owner, , $old, $new] = $this->fixture();

        $this->publication($old, true);
        $this->publication($new, false);

        $before = $this->state()['page_publications'];

        $response = $this->actingAs($owner)->patchJson(
            $this->endpoint($new),
            $this->payload($old, $new)
        )
            ->assertOk()
            ->assertJsonPath(
                'home_page.publication.status',
                'unpublished'
            )
            ->assertJsonPath(
                'home_page.publication.has_unpublished_changes',
                true
            )
            ->assertJsonPath(
                'pages.0.publication.status',
                'published'
            )
            ->assertJsonMissingPath('home_page.snapshot')
            ->assertJsonMissingPath('home_page.publication_key');

        $this->assertSame(
            $before,
            $this->state()['page_publications']
        );

        $this->assertSame(
            'draft',
            $new->fresh()->status
        );
    }

    public function test_update_failure_rolls_back(): void
    {
        [$owner, , $old, $new] = $this->fixture();

        $before = $this->state();
        $level = DB::transactionLevel();
        $observed = false;

        Event::listen(
            'eloquent.updated: ' . Page::class,
            function (Page $page) use ($new, &$observed): void {
                if ($page->id === $new->id && $page->is_home) {
                    $observed = true;
                    throw new RuntimeException('TEST_HOME_ROLLBACK');
                }
            }
        );

        $this->actingAs($owner)->patchJson(
            $this->endpoint($new),
            $this->payload($old, $new)
        )
            ->assertStatus(500)
            ->assertJsonPath('code', 'INTERNAL_SERVER_ERROR');

        $this->assertTrue($observed);
        $this->assertSame($before, $this->state());
        $this->assertSame($level, DB::transactionLevel());
    }

    public function test_response_integrity_failure_rolls_back(): void
    {
        [$owner, $site, $old, $new] = $this->fixture();

        $third = $this->page($owner, $site, 'third');
        $this->publication($third, true, 10);

        $before = $this->state();
        $level = DB::transactionLevel();

        $this->actingAs($owner)->patchJson(
            $this->endpoint($new),
            $this->payload($old, $new)
        )
            ->assertStatus(500)
            ->assertJsonPath('code', 'INTERNAL_SERVER_ERROR');

        $this->assertSame($before, $this->state());
        $this->assertSame($level, DB::transactionLevel());
    }
}
