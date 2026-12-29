<?php

namespace Tests\Feature;

use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use App\Services\PageHomeService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Mockery;
use PHPUnit\Framework\Attributes\DataProvider;
use RuntimeException;
use Tests\TestCase;

class PageCreationIdBoundaryTest extends TestCase
{
    use RefreshDatabase;

    private const MAX_ID = 9007199254740991;

    private function fixture(): array
    {
        $this->assertSame('sqlite', DB::connection()->getDriverName());
        $this->assertSame(':memory:', DB::connection()->getDatabaseName());

        $owner = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'ID Boundary Test',
            'slug' => 'id-boundary-site',
            'status' => 'draft',
        ]);

        return [$owner, $site];
    }

    private function endpoint(Site $site): string
    {
        return '/sites/' . $site->id . '/pages';
    }

    private function payload(): array
    {
        return [
            'title' => 'Boundary Page',
            'slug' => 'boundary-page',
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

    private function assertAcceptedId(int $id): void
    {
        [$owner, $site] = $this->fixture();

        $beforeLevel = DB::transactionLevel();

        $service = Mockery::mock(PageHomeService::class);

        $service->shouldReceive('createPage')
            ->once()
            ->andReturnUsing(
                function (
                    User $actor,
                    Site $targetSite,
                    array $attributes
                ) use ($owner, $site, $id, $beforeLevel): Page {
                    $this->assertSame($owner->id, $actor->id);
                    $this->assertSame($site->id, $targetSite->id);

                    $this->assertGreaterThan(
                        $beforeLevel,
                        DB::transactionLevel()
                    );

                    $page = new Page();

                    $page->forceFill([
                        'id' => $id,
                        'site_id' => $targetSite->id,
                        'title' => $attributes['title'],
                        'slug' => $attributes['slug'],
                        'sort_order' => 0,
                        'is_home' => true,
                        'status' => 'draft',
                        'revision' => 0,
                    ]);

                    if (!$page->save()) {
                        throw new RuntimeException(
                            'BOUNDARY_FIXTURE_INSERT_FAILED'
                        );
                    }

                    return $page;
                }
            );

        $this->app->instance(
            PageHomeService::class,
            $service
        );

        $response = $this->actingAs($owner)
            ->postJson(
                $this->endpoint($site),
                $this->payload()
            )
            ->assertCreated();

        $this->assertIsInt($response->json('id'));
        $this->assertSame($id, $response->json('id'));

        $this->assertDatabaseHas('pages', [
            'id' => $id,
            'site_id' => $site->id,
            'slug' => 'boundary-page',
            'is_home' => true,
        ]);

        $this->assertSame(
            $id,
            Page::query()->findOrFail($id)->getKey()
        );

        $this->assertSame(
            $beforeLevel,
            DB::transactionLevel()
        );
    }

    private function assertRejectedId(mixed $id): void
    {
        [$owner, $site] = $this->fixture();

        $before = $this->pageState();
        $beforeLevel = DB::transactionLevel();

        $page = Mockery::mock(Page::class);

        $page->shouldReceive('getKey')
            ->once()
            ->andReturn($id);

        $page->shouldNotReceive('refresh');

        $service = Mockery::mock(PageHomeService::class);

        $service->shouldReceive('createPage')
            ->once()
            ->andReturnUsing(
                function () use ($page, $beforeLevel): Page {
                    $this->assertGreaterThan(
                        $beforeLevel,
                        DB::transactionLevel()
                    );

                    return $page;
                }
            );

        $this->app->instance(
            PageHomeService::class,
            $service
        );

        $this->withoutExceptionHandling();

        $caught = false;

        try {
            $this->actingAs($owner)
                ->postJson(
                    $this->endpoint($site),
                    $this->payload()
                );
        } catch (RuntimeException $exception) {
            $this->assertSame(
                'PAGE_CREATION_INVALID_ID',
                $exception->getMessage()
            );

            $caught = true;
        }

        $this->assertTrue(
            $caught,
            'Expected ID validation exception was not thrown.'
        );

        $this->assertSame($before, $this->pageState());

        $this->assertSame(
            $beforeLevel,
            DB::transactionLevel()
        );
    }

    // CREATE-04
    public function test_minimum_id_is_accepted(): void
    {
        $this->assertAcceptedId(1);
    }

    // CREATE-05
    public function test_maximum_safe_id_is_accepted(): void
    {
        $this->assertAcceptedId(self::MAX_ID);
    }

    // CREATE-07
    public function test_zero_id_is_rejected(): void
    {
        $this->assertRejectedId(0);
    }

    // CREATE-08
    public function test_negative_id_is_rejected(): void
    {
        $this->assertRejectedId(-1);
    }

    public static function invalidIdTypes(): array
    {
        return [
            'numeric-string' => ['1'],
            'maximum-string' => ['9007199254740991'],
            'non-numeric-string' => ['invalid'],
            'integer-valued-float' => [1.0],
            'fractional-float' => [1.5],
            'boolean-true' => [true],
            'boolean-false' => [false],
            'empty-array' => [[]],
        ];
    }

    // CREATE-09
    #[DataProvider('invalidIdTypes')]
    public function test_invalid_id_type_is_rejected(
        mixed $id
    ): void {
        $this->assertRejectedId($id);
    }

    // CREATE-10
    public function test_missing_id_is_rejected(): void
    {
        $this->assertRejectedId(null);
    }
}
