<?php

namespace Tests\Feature;

use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class PagePublicationSummaryTest extends TestCase
{
    use RefreshDatabase;

    private function fixture(bool $withPage = true): array
    {
        $owner = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'Publication test',
            'slug' => 'site-' . Str::uuid(),
            'status' => 'draft',
        ]);

        $page = $withPage
            ? $site->pages()->create([
                'title' => 'Test page',
                'slug' => 'editing-slug',
                'sort_order' => 0,
                'is_home' => true,
                'status' => 'draft',
            ])
            : null;

        return [$owner, $site, $page];
    }

    private function publication(
        Page $page,
        int $revision,
        bool $stopped
    ): void {
        DB::table('page_publications')->insert([
            'site_id' => $page->site_id,
            'page_id' => $page->id,
            'published_slug' => 'published-slug',
            'snapshot' => '{"private_test_marker":true}',
            'source_revision' => $revision,
            'publication_key' => (string) Str::uuid(),
            'published_at' => now()->subDay(),
            'unpublished_at' => $stopped ? now() : null,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function databaseState(): array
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

    public static function states(): array
    {
        return [
            'never published' =>
                [0, null, false, 'never_published', false],

            'published current' =>
                [2, 2, false, 'published', false],

            'published changed' =>
                [3, 2, false, 'published', true],

            'unpublished current' =>
                [2, 2, true, 'unpublished', false],

            'unpublished changed' =>
                [3, 2, true, 'unpublished', true],
        ];
    }

    #[DataProvider('states')]
    public function test_publication_state(
        int $revision,
        ?int $sourceRevision,
        bool $stopped,
        string $status,
        bool $changed
    ): void {
        [$owner, $site, $page] = $this->fixture();

        $page->forceFill(['revision' => $revision])->save();

        if ($sourceRevision !== null) {
            $this->publication(
                $page,
                $sourceRevision,
                $stopped
            );
        }

        $before = $this->databaseState();

        $expected = [
            'status' => $status,
            'published_slug' => $sourceRevision === null
                ? null
                : 'published-slug',
            'public_url' => $status === 'published'
                ? '/s/' . $site->id . '/published-slug'
                : null,
            'source_revision' => $sourceRevision,
            'has_unpublished_changes' => $changed,
        ];

        $list = $this->actingAs($owner)
            ->getJson("/sites/{$site->id}/pages")
            ->assertOk()
            ->assertJsonCount(1);

        $detail = $this
            ->getJson("/pages/{$page->id}")
            ->assertOk();

        $this->assertSame(
            $expected,
            $list->json('0.publication')
        );

        $this->assertSame(
            $expected,
            $detail->json('publication')
        );

        $this->assertSame(
            $list->json('0'),
            $detail->json()
        );

        $this->assertSame(
            $revision,
            $detail->json('revision')
        );

        foreach ([
            'publication_record_id',
            'publication_slug',
            'publication_revision',
            'publication_stopped_at',
            'snapshot',
            'publication_key',
        ] as $field) {
            $this->assertArrayNotHasKey(
                $field,
                $detail->json()
            );

            $this->assertArrayNotHasKey(
                $field,
                $detail->json('publication')
            );
        }

        $this->assertSame(
            $before,
            $this->databaseState()
        );
    }

    public function test_empty_site_returns_empty_array(): void
    {
        [$owner, $site] = $this->fixture(false);

        $this->actingAs($owner)
            ->getJson("/sites/{$site->id}/pages")
            ->assertOk()
            ->assertExactJson([]);
    }

    public function test_unauthenticated_requests_are_rejected(): void
    {
        [, $site, $page] = $this->fixture();

        $this->getJson("/sites/{$site->id}/pages")
            ->assertUnauthorized();

        $this->getJson("/pages/{$page->id}")
            ->assertUnauthorized();
    }

    public function test_other_owner_is_rejected(): void
    {
        [, $site, $page] = $this->fixture();

        $other = User::factory()->create();

        $this->actingAs($other)
            ->getJson("/sites/{$site->id}/pages")
            ->assertForbidden();

        $this->getJson("/pages/{$page->id}")
            ->assertForbidden();
    }

    public function test_missing_resources_return_404(): void
    {
        [$owner] = $this->fixture();

        $this->actingAs($owner)
            ->getJson('/sites/999999/pages')
            ->assertNotFound();

        $this->getJson('/pages/999999')
            ->assertNotFound();
    }

    public function test_list_is_ordered_and_site_scoped(): void
    {
        [$owner, $site, $first] = $this->fixture();
        $this->fixture();

        $second = $site->pages()->create([
            'title' => 'Second',
            'slug' => 'second',
            'sort_order' => 2,
            'is_home' => false,
            'status' => 'draft',
        ]);

        $third = $site->pages()->create([
            'title' => 'Third',
            'slug' => 'third',
            'sort_order' => 1,
            'is_home' => false,
            'status' => 'draft',
        ]);

        $response = $this->actingAs($owner)
            ->getJson("/sites/{$site->id}/pages")
            ->assertOk()
            ->assertJsonCount(3);

        $this->assertSame(
            [$first->id, $third->id, $second->id],
            array_column($response->json(), 'id')
        );
    }

    public function test_invalid_source_revision_fails_closed(): void
    {
        [$owner, $site, $page] = $this->fixture();

        $this->publication($page, 1, false);

        $before = $this->databaseState();

        $this->actingAs($owner)
            ->getJson("/sites/{$site->id}/pages")
            ->assertStatus(500);

        $this->getJson("/pages/{$page->id}")
            ->assertStatus(500);

        $this->assertSame(
            $before,
            $this->databaseState()
        );
    }
}
