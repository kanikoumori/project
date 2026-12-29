<?php

namespace Tests\Feature;

use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use App\Services\PageHomeService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use RuntimeException;
use Tests\TestCase;

class PageCreationApiTest extends TestCase
{
    use RefreshDatabase;

    private const MAX_ID = 9007199254740991;

    private function createSite(
        User $owner,
        string $slug = 'create-api-site'
    ): Site {
        return Site::create([
            'user_id' => $owner->id,
            'title' => 'Creation API Test',
            'slug' => $slug,
            'status' => 'draft',
        ]);
    }

    private function fixture(): array
    {
        $owner = User::factory()->create();
        $site = $this->createSite($owner);

        return [$owner, $site];
    }

    private function endpoint(Site $site): string
    {
        return '/sites/' . $site->id . '/pages';
    }

    private function payload(string $slug = 'first'): array
    {
        return [
            'title' => 'Page ' . $slug,
            'slug' => $slug,
        ];
    }

    private function pageState(): array
    {
        return DB::table('pages')
            ->orderBy('id')
            ->get()
            ->map(fn ($row) => (array) $row)
            ->all();
    }

    // CREATE-01
    public function test_first_page_creation_sets_home(): void
    {
        [$owner, $site] = $this->fixture();

        $response = $this->actingAs($owner)
            ->postJson($this->endpoint($site), $this->payload());

        $response->assertCreated()
            ->assertJsonPath('site_id', $site->id)
            ->assertJsonPath('is_home', true)
            ->assertJsonPath('sort_order', 0)
            ->assertJsonPath('status', 'draft')
            ->assertJsonPath('revision', 0);

        $this->assertDatabaseHas('pages', [
            'id' => $response->json('id'),
            'site_id' => $site->id,
            'slug' => 'first',
            'is_home' => true,
        ]);

        $this->assertSame(1, $site->pages()->count());
    }

    // CREATE-02
    public function test_second_page_preserves_existing_home(): void
    {
        [$owner, $site] = $this->fixture();

        $first = app(PageHomeService::class)->createPage(
            $owner,
            $site,
            $this->payload()
        );

        $before = $first->fresh()->getRawOriginal();

        $this->actingAs($owner)
            ->postJson(
                $this->endpoint($site),
                $this->payload('second')
            )
            ->assertCreated()
            ->assertJsonPath('is_home', false)
            ->assertJsonPath('sort_order', 1);

        $this->assertSame(
            $before,
            $first->fresh()->getRawOriginal()
        );

        $this->assertSame(2, $site->pages()->count());

        $this->assertSame(
            1,
            $site->pages()->where('is_home', true)->count()
        );
    }

    // CREATE-03
    public function test_response_id_is_safe_json_integer(): void
    {
        [$owner, $site] = $this->fixture();

        $response = $this->actingAs($owner)
            ->postJson($this->endpoint($site), $this->payload())
            ->assertCreated();

        $id = $response->json('id');

        $this->assertIsInt($id);
        $this->assertGreaterThanOrEqual(1, $id);
        $this->assertLessThanOrEqual(self::MAX_ID, $id);

        $this->assertSame(
            $id,
            Page::query()->findOrFail($id)->getKey()
        );
    }

    // CREATE-06
    public function test_unsafe_generated_id_rolls_back_insert(): void
    {
        [$owner, $site] = $this->fixture();

        $before = $this->pageState();
        $level = DB::transactionLevel();
        $insertObserved = false;

        Event::listen(
            'eloquent.created: ' . Page::class,
            function (Page $page) use (&$insertObserved): void {
                $insertObserved = DB::table('pages')
                    ->where('id', $page->getKey())
                    ->exists();

                $page->setAttribute('id', self::MAX_ID + 1);
            }
        );

        $this->actingAs($owner)
            ->postJson($this->endpoint($site), $this->payload())
            ->assertStatus(500);

        $this->assertTrue($insertObserved);
        $this->assertSame($before, $this->pageState());
        $this->assertSame($level, DB::transactionLevel());
    }

    // CREATE-11
    public function test_invalid_title_is_rejected(): void
    {
        [$owner, $site] = $this->fixture();

        $this->actingAs($owner)
            ->postJson($this->endpoint($site), [
                'title' => '',
                'slug' => 'first',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('title');

        $this->assertSame(0, $site->pages()->count());
    }

    // CREATE-12
    public function test_invalid_slug_is_rejected(): void
    {
        [$owner, $site] = $this->fixture();

        $this->actingAs($owner)
            ->postJson($this->endpoint($site), [
                'title' => 'First',
                'slug' => '',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('slug');

        $this->assertSame(0, $site->pages()->count());
    }

    // CREATE-13
    public function test_duplicate_slug_is_rejected(): void
    {
        [$owner, $site] = $this->fixture();

        app(PageHomeService::class)->createPage(
            $owner,
            $site,
            $this->payload()
        );

        $before = $this->pageState();

        $this->actingAs($owner)
            ->postJson($this->endpoint($site), $this->payload())
            ->assertUnprocessable()
            ->assertJsonValidationErrors('slug');

        $this->assertSame($before, $this->pageState());
    }

    // CREATE-14
    public function test_unauthenticated_creation_is_rejected(): void
    {
        [, $site] = $this->fixture();

        $before = $this->pageState();

        $this->postJson($this->endpoint($site), $this->payload())
            ->assertUnauthorized();

        $this->assertSame($before, $this->pageState());
    }

    // CREATE-15
    public function test_non_owner_cannot_create_page(): void
    {
        [, $site] = $this->fixture();

        $other = User::factory()->create();
        $before = $this->pageState();

        $this->actingAs($other)
            ->postJson($this->endpoint($site), $this->payload())
            ->assertForbidden();

        $this->assertSame($before, $this->pageState());
    }

    // CREATE-16
    public function test_missing_site_is_rejected(): void
    {
        [$owner, $site] = $this->fixture();

        $missingId = $site->id;
        $site->delete();

        $before = $this->pageState();

        $this->actingAs($owner)
            ->postJson(
                '/sites/' . $missingId . '/pages',
                $this->payload()
            )
            ->assertNotFound();

        $this->assertSame($before, $this->pageState());
    }

    // CREATE-18
    public function test_invalid_home_state_rejects_creation(): void
    {
        [$owner, $site] = $this->fixture();

        $site->pages()->create([
            'title' => 'Existing',
            'slug' => 'existing',
            'sort_order' => 0,
            'is_home' => false,
            'status' => 'draft',
        ]);

        $before = $this->pageState();

        $this->actingAs($owner)
            ->postJson($this->endpoint($site), $this->payload())
            ->assertStatus(500);

        $this->assertSame($before, $this->pageState());
    }

    // CREATE-19
    public function test_exception_after_insert_rolls_back_creation(): void
    {
        [$owner, $site] = $this->fixture();

        $before = $this->pageState();
        $level = DB::transactionLevel();
        $insertObserved = false;

        Event::listen(
            'eloquent.created: ' . Page::class,
            function (Page $page) use (&$insertObserved): void {
                $insertObserved = DB::table('pages')
                    ->where('id', $page->getKey())
                    ->exists();

                throw new RuntimeException(
                    'CREATE_API_TEST_AFTER_INSERT'
                );
            }
        );

        $this->actingAs($owner)
            ->postJson($this->endpoint($site), $this->payload())
            ->assertStatus(500);

        $this->assertTrue($insertObserved);
        $this->assertSame($before, $this->pageState());
        $this->assertSame($level, DB::transactionLevel());
    }

    // CREATE-20
    public function test_creation_preserves_other_site_pages(): void
    {
        [$owner, $site] = $this->fixture();

        $otherSite = $this->createSite($owner, 'other-site');

        $otherPage = app(PageHomeService::class)->createPage(
            $owner,
            $otherSite,
            $this->payload()
        );

        $before = $otherPage->fresh()->getRawOriginal();

        $this->actingAs($owner)
            ->postJson($this->endpoint($site), $this->payload())
            ->assertCreated()
            ->assertJsonPath('is_home', true);

        $this->assertSame(
            $before,
            $otherPage->fresh()->getRawOriginal()
        );

        $this->assertSame(1, $otherSite->pages()->count());
        $this->assertSame(1, $site->pages()->count());
    }
}
