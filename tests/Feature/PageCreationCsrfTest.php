<?php

namespace Tests\Feature;

use App\Models\Site;
use App\Models\User;
use App\Services\PageHomeService;
use Illuminate\Foundation\Http\Middleware\ValidateCsrfToken;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Mockery;
use Tests\TestCase;

/**
 * Test-only middleware.
 *
 * Keep Laravel's actual token validation logic enabled
 * while disabling only the unit-test bypass.
 */
class PageCreationStrictCsrfMiddleware extends ValidateCsrfToken
{
    protected function runningUnitTests()
    {
        return false;
    }
}

class PageCreationCsrfTest extends TestCase
{
    use RefreshDatabase;

    private const SESSION_TOKEN =
        'page-creation-test-session-token';

    protected function setUp(): void
    {
        parent::setUp();

        $this->assertSame(
            'sqlite',
            DB::connection()->getDriverName()
        );

        $this->assertSame(
            ':memory:',
            DB::connection()->getDatabaseName()
        );

        $this->app->bind(
            ValidateCsrfToken::class,
            PageCreationStrictCsrfMiddleware::class
        );

        $this->assertInstanceOf(
            PageCreationStrictCsrfMiddleware::class,
            $this->app->make(ValidateCsrfToken::class)
        );
    }

    private function fixture(): array
    {
        $owner = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'CSRF API Test',
            'slug' => 'csrf-api-site',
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
            'title' => 'CSRF Test Page',
            'slug' => 'csrf-test-page',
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

    private function assertRejectedToken(
        ?string $requestToken
    ): void {
        [$owner, $site] = $this->fixture();

        $before = $this->pageState();
        $beforeLevel = DB::transactionLevel();

        $service = Mockery::mock(PageHomeService::class);

        $service->shouldNotReceive('createPage');

        $this->app->instance(
            PageHomeService::class,
            $service
        );

        $headers = [];

        if ($requestToken !== null) {
            $headers['X-CSRF-TOKEN'] = $requestToken;
        }

        $this->actingAs($owner)
            ->withSession([
                '_token' => self::SESSION_TOKEN,
            ])
            ->postJson(
                $this->endpoint($site),
                $this->payload(),
                $headers
            )
            ->assertStatus(419);

        $this->assertSame(
            $before,
            $this->pageState()
        );

        $this->assertSame(
            $beforeLevel,
            DB::transactionLevel()
        );

        $this->assertSame(
            0,
            $site->pages()->count()
        );
    }

    // CREATE-17-A
    public function test_missing_csrf_token_is_rejected(): void
    {
        $this->assertRejectedToken(null);
    }

    // CREATE-17-B
    public function test_mismatched_csrf_token_is_rejected(): void
    {
        $this->assertRejectedToken(
            'different-csrf-token'
        );
    }

    // CREATE-17-C
    public function test_valid_csrf_token_allows_creation(): void
    {
        [$owner, $site] = $this->fixture();

        $beforeLevel = DB::transactionLevel();

        $response = $this->actingAs($owner)
            ->withSession([
                '_token' => self::SESSION_TOKEN,
            ])
            ->postJson(
                $this->endpoint($site),
                $this->payload(),
                [
                    'X-CSRF-TOKEN' => self::SESSION_TOKEN,
                ]
            )
            ->assertCreated()
            ->assertJsonPath('is_home', true)
            ->assertJsonPath('revision', 0);

        $this->assertIsInt(
            $response->json('id')
        );

        $this->assertDatabaseHas('pages', [
            'id' => $response->json('id'),
            'site_id' => $site->id,
            'slug' => 'csrf-test-page',
            'is_home' => true,
        ]);

        $this->assertSame(
            1,
            $site->pages()->count()
        );

        $this->assertSame(
            $beforeLevel,
            DB::transactionLevel()
        );
    }
}
