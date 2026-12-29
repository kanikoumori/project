<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class PublicImageApiTest extends TestCase
{
    use RefreshDatabase {
        refreshDatabase as private performRefreshDatabase;
    }

    public function refreshDatabase(): void
    {
        $driver = config('database.default');
        $database = config("database.connections.{$driver}.database");

        if ($driver === 'sqlite' && $database === ':memory:') {
            $this->performRefreshDatabase();
            return;
        }

        $expected = getenv('P206_PG_EXPECTED');

        if (
            $driver === 'pgsql'
            && is_string($expected)
            && preg_match('/^cms_project_p2_06_image_[a-f0-9]{12}$/D', $expected)
            && $database === $expected
            && DB::selectOne('SELECT current_database() AS name')->name === $expected
        ) {
            $this->performRefreshDatabase();
            return;
        }

        throw new \RuntimeException('Unsafe test database');
    }

    private function makeSite(): Site
    {
        return Site::create([
            'user_id' => User::factory()->create()->id,
            'title' => 'Image validation site',
            'slug' => 'image-' . Str::random(12),
            'status' => 'draft',
        ]);
    }

    private function makePage(Site $site): Page
    {
        $count = $site->pages()->count();

        return Page::create([
            'site_id' => $site->id,
            'title' => 'Image validation page',
            'slug' => 'page-' . Str::random(12),
            'sort_order' => $count,
            'is_home' => $count === 0,
            'status' => 'draft',
        ]);
    }

    private function imageFixture(Site $site): array
    {
        $bytes = base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV1sAAAAASUVORK5CYII=',
            true
        );

        $response = $this
            ->actingAs($site->user)
            ->post("/sites/{$site->id}/images", [
                'file' => UploadedFile::fake()
                    ->createWithContent('sample.png', $bytes),
            ], [
                'Accept' => 'application/json',
                'Content-Type' => 'multipart/form-data',
            ]);

        $response->assertCreated();

        auth()->guard()->logout();
        $this->app['auth']->forgetGuards();
        $this->assertGuest();

        return [(int) $response->json('id'), $bytes];
    }

    private function snapshot(int $id): array
    {
        return [
            'blocks' => [
                [
                    'type' => 'image',
                    'data' => ['image_id' => $id],
                ],
            ],
        ];
    }

    private function publish(
        Page $page,
        mixed $snapshot,
        bool $active = true
    ): void {
        DB::table('page_publications')->insert([
            'site_id' => $page->site_id,
            'page_id' => $page->id,
            'published_slug' => $page->slug,
            'source_revision' => $page->revision,
            'snapshot' => json_encode($snapshot, JSON_THROW_ON_ERROR),
            'publication_key' => (string) Str::uuid(),
            'published_at' => now(),
            'unpublished_at' => $active ? null : now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    public function test_guest_can_read_published_image(): void
    {
        $site = $this->makeSite();
        [$id, $bytes] = $this->imageFixture($site);

        $this->publish($this->makePage($site), $this->snapshot($id));

        $response = $this->get("/s/{$site->id}/assets/{$id}");

        $response->assertOk()
            ->assertHeader('Content-Type', 'image/png')
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('Content-Length', (string) strlen($bytes))
            ->assertContent($bytes);

        $this->assertStringContainsString(
            'no-store',
            $response->headers->get('Cache-Control')
        );
    }

    public function test_unpublished_image_returns_404(): void
    {
        $site = $this->makeSite();
        [$id] = $this->imageFixture($site);

        $this->publish(
            $this->makePage($site),
            $this->snapshot($id),
            false
        );

        $this->get("/s/{$site->id}/assets/{$id}")->assertNotFound();
    }

    public function test_draft_block_reference_is_not_public(): void
    {
        $site = $this->makeSite();
        [$id] = $this->imageFixture($site);

        $page = $this->makePage($site);

        $page->blocks()->create([
            'type' => 'image',
            'data' => ['image_id' => $id],
            'sort_order' => 0,
        ]);

        $this->publish($page, ['blocks' => []]);

        $this->get("/s/{$site->id}/assets/{$id}")->assertNotFound();
    }

    public function test_another_active_page_preserves_access(): void
    {
        $site = $this->makeSite();
        [$id, $bytes] = $this->imageFixture($site);

        $this->publish(
            $this->makePage($site),
            $this->snapshot($id),
            false
        );

        $this->publish(
            $this->makePage($site),
            $this->snapshot($id)
        );

        $this->get("/s/{$site->id}/assets/{$id}")
            ->assertOk()
            ->assertContent($bytes);
    }

    public function test_cross_site_image_is_never_public(): void
    {
        $owner = $this->makeSite();
        $other = $this->makeSite();

        [$id] = $this->imageFixture($owner);

        $this->publish(
            $this->makePage($other),
            $this->snapshot($id)
        );

        $this->get("/s/{$other->id}/assets/{$id}")->assertNotFound();
        $this->get("/s/{$owner->id}/assets/{$id}")->assertNotFound();
    }

    public function test_no_publication_returns_404(): void
    {
        $site = $this->makeSite();
        [$id] = $this->imageFixture($site);

        $this->get("/s/{$site->id}/assets/{$id}")->assertNotFound();
    }

    public static function invalidReferences(): array
    {
        return [
            'string ID' => ['string'],
            'non-image block' => ['text'],
            'nested reference' => ['nested'],
            'wrong root shape' => ['root'],
            'empty block list' => ['empty'],
        ];
    }

    #[DataProvider('invalidReferences')]
    public function test_invalid_snapshot_reference_returns_404(
        string $mode
    ): void {
        $site = $this->makeSite();
        [$id] = $this->imageFixture($site);

        $snapshot = match ($mode) {
            'string' => [
                'blocks' => [[
                    'type' => 'image',
                    'data' => ['image_id' => (string) $id],
                ]],
            ],
            'text' => [
                'blocks' => [[
                    'type' => 'text',
                    'data' => ['image_id' => $id],
                ]],
            ],
            'nested' => [
                'blocks' => [[
                    'type' => 'image',
                    'data' => ['nested' => ['image_id' => $id]],
                ]],
            ],
            'root' => $this->snapshot($id)['blocks'],
            'empty' => ['blocks' => []],
        };

        $this->publish($this->makePage($site), $snapshot);

        $this->get("/s/{$site->id}/assets/{$id}")->assertNotFound();
    }

    public function test_missing_and_invalid_ids_return_404(): void
    {
        $site = $this->makeSite();

        $this->get("/s/{$site->id}/assets/999999")->assertNotFound();
        $this->get("/s/{$site->id}/assets/0")->assertNotFound();
        $this->get("/s/{$site->id}/assets/999999999999999999999")
            ->assertNotFound();
    }
}