<?php

namespace Tests\Feature;

use App\Models\Block;
use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Session\TokenMismatchException;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Http\Request;
use Illuminate\Testing\TestResponse;
use RuntimeException;
use Tests\TestCase;

class BlockApiErrorResponseTest extends TestCase
{
    use RefreshDatabase;

    private function createOwnedPage(): array
    {
        $owner = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'API Error Test Site',
            'slug' => 'api-error-test-site',
            'status' => 'draft',
        ]);

        $page = Page::create([
            'site_id' => $site->id,
            'title' => 'API Error Test Page',
            'slug' => 'api-error-test-page',
            'sort_order' => 0,
            'is_home' => true,
            'status' => 'draft',
        ]);

        Block::create([
            'page_id' => $page->id,
            'type' => 'text',
            'data' => ['content' => " A\n\nB "],
            'sort_order' => 0,
        ]);

        return [$owner, $page];
    }

    private function payload(int $revision = 0): array
    {
        return [
            'schema_version' => 1,
            'revision' => $revision,
            'blocks' => [],
        ];
    }

    private function snapshot(Page $page): array
    {
        return [
            'page' => $page->fresh()->getAttributes(),
            'blocks' => $page->blocks()
                ->orderBy('id')
                ->get()
                ->map(fn ($block) => $block->getAttributes())
                ->all(),
        ];
    }

    private function assertApiError(
        TestResponse $response,
        int $status,
        string $code
    ): void {
        $response->assertStatus($status)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', $code)
            ->assertJsonStructure([
                'success',
                'code',
                'message',
            ]);

        $this->assertStringContainsString(
            'application/json',
            $response->headers->get('Content-Type', '')
        );

        $this->assertIsString($response->json('message'));
        $this->assertNotSame('', $response->json('message'));
    }

    public function test_b01_requires_authentication(): void
    {
        [, $page] = $this->createOwnedPage();
        $before = $this->snapshot($page);

        $this->assertApiError(
            $this->getJson("/pages/{$page->id}/blocks"),
            401,
            'UNAUTHENTICATED'
        );

        $this->assertSame($before, $this->snapshot($page));
    }

    public function test_b02_requires_authentication(): void
    {
        [, $page] = $this->createOwnedPage();
        $before = $this->snapshot($page);

        $this->assertApiError(
            $this->postJson(
                "/pages/{$page->id}/blocks/bulk",
                $this->payload()
            ),
            401,
            'UNAUTHENTICATED'
        );

        $this->assertSame($before, $this->snapshot($page));
    }

    public function test_b01_rejects_other_users(): void
    {
        [, $page] = $this->createOwnedPage();
        $other = User::factory()->create();
        $before = $this->snapshot($page);

        $this->assertApiError(
            $this->actingAs($other)
                ->getJson("/pages/{$page->id}/blocks"),
            403,
            'FORBIDDEN'
        );

        $this->assertSame($before, $this->snapshot($page));
    }

    public function test_b02_rejects_other_users(): void
    {
        [, $page] = $this->createOwnedPage();
        $other = User::factory()->create();
        $before = $this->snapshot($page);

        $this->assertApiError(
            $this->actingAs($other)->postJson(
                "/pages/{$page->id}/blocks/bulk",
                $this->payload()
            ),
            403,
            'FORBIDDEN'
        );

        $this->assertSame($before, $this->snapshot($page));
    }

    public function test_b01_returns_not_found(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $before = $this->snapshot($page);

        $this->assertApiError(
            $this->actingAs($owner)
                ->getJson('/pages/999999/blocks'),
            404,
            'NOT_FOUND'
        );

        $this->assertSame($before, $this->snapshot($page));
    }

    public function test_b02_returns_not_found(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $before = $this->snapshot($page);

        $this->assertApiError(
            $this->actingAs($owner)->postJson(
                '/pages/999999/blocks/bulk',
                $this->payload()
            ),
            404,
            'NOT_FOUND'
        );

        $this->assertSame($before, $this->snapshot($page));
    }

    public function test_csrf_exception_is_rendered_as_json(): void
    {
        $request = Request::create(
            '/pages/1/blocks/bulk',
            'POST'
        );

        $response = app(ExceptionHandler::class)->render(
            $request,
            new TokenMismatchException('Test CSRF exception')
        );

        $this->assertApiError(
            TestResponse::fromBaseResponse($response),
            419,
            'CSRF_TOKEN_MISMATCH'
        );
    }

    public function test_b01_internal_exception_is_rendered_safely(): void
    {
        config(['app.debug' => true]);

        $request = Request::create(
            '/pages/1/blocks',
            'GET'
        );

        $response = app(ExceptionHandler::class)->render(
            $request,
            new RuntimeException('TEST_INTERNAL_SECRET')
        );

        $result = TestResponse::fromBaseResponse($response);

        $this->assertApiError(
            $result,
            500,
            'INTERNAL_SERVER_ERROR'
        );

        $result->assertExactJson([
            'success' => false,
            'code' => 'INTERNAL_SERVER_ERROR',
            'message' => 'サーバー内部でエラーが発生しました。',
        ]);

        $this->assertStringNotContainsString(
            'TEST_INTERNAL_SECRET',
            $response->getContent()
        );
    }

    public function test_b02_internal_exception_is_rendered_safely(): void
    {
        config(['app.debug' => true]);

        $request = Request::create(
            '/pages/1/blocks/bulk',
            'POST'
        );

        $response = app(ExceptionHandler::class)->render(
            $request,
            new RuntimeException('TEST_INTERNAL_SECRET')
        );

        $result = TestResponse::fromBaseResponse($response);

        $this->assertApiError(
            $result,
            500,
            'INTERNAL_SERVER_ERROR'
        );

        $result->assertExactJson([
            'success' => false,
            'code' => 'INTERNAL_SERVER_ERROR',
            'message' => 'サーバー内部でエラーが発生しました。',
        ]);

        $this->assertStringNotContainsString(
            'TEST_INTERNAL_SECRET',
            $response->getContent()
        );
    }

    public function test_validation_error_contract_is_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $before = $this->snapshot($page);

        $response = $this->actingAs($owner)->postJson(
            "/pages/{$page->id}/blocks/bulk",
            ['blocks' => []]
        );

        $this->assertApiError(
            $response,
            422,
            'VALIDATION_ERROR'
        );

        $response->assertJsonValidationErrors([
            'schema_version',
            'revision',
        ]);

        $this->assertSame($before, $this->snapshot($page));
    }

    public function test_revision_conflict_contract_is_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $page->revision = 1;
        $page->save();

        $before = $this->snapshot($page);

        $response = $this->actingAs($owner)->postJson(
            "/pages/{$page->id}/blocks/bulk",
            $this->payload(0)
        );

        $this->assertApiError(
            $response,
            409,
            'REVISION_CONFLICT'
        );

        $response->assertJsonPath('current_revision', 1);

        $this->assertSame($before, $this->snapshot($page));
    }

    public function test_unrelated_web_route_keeps_login_redirect(): void
    {
        $this->get('/dashboard')
            ->assertRedirect(route('login'));
    }
}
