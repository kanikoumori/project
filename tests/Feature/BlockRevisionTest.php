<?php

namespace Tests\Feature;

use App\Models\Block;
use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class BlockRevisionTest extends TestCase
{
    use RefreshDatabase;

    private function createOwnedPage(): array
    {
        $owner = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'Revision Test Site',
            'slug' => 'revision-test-site',
            'status' => 'draft',
        ]);

        $page = Page::create([
            'site_id' => $site->id,
            'title' => 'Revision Test',
            'slug' => 'revision-test',
            'sort_order' => 0,
            'is_home' => true,
            'status' => 'draft',
        ]);

        return [$owner, $page];
    }

    private function payload(int $revision, array $blocks = []): array
    {
        return [
            'schema_version' => 1,
            'revision' => $revision,
            'blocks' => $blocks,
        ];
    }

    private function textBlock(string $content): array
    {
        return [
            'type' => 'text',
            'data' => ['content' => $content],
            'sortOrder' => 0,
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
    public function test_revision_increases_on_successful_saves(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $this->assertSame(0, $page->fresh()->revision);

        $url = "/pages/{$page->id}/blocks/bulk";

        $first = $this->actingAs($owner)->postJson(
            $url,
            $this->payload(0, [$this->textBlock("A\nB")])
        )->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('revision', 1);

        $id = $first->json('blockIds.0');

        $this->assertSame(1, $page->fresh()->revision);

        $block = $this->textBlock("A\nB");
        $block['id'] = $id;

        $this->postJson(
            $url,
            $this->payload(1, [$block])
        )->assertOk()->assertExactJson([
            'success' => true,
            'revision' => 2,
            'blockIds' => [$id],
        ]);

        $this->assertSame(2, $page->fresh()->revision);

        $this->getJson("/pages/{$page->id}/blocks")
            ->assertOk()
            ->assertJsonPath('schema_version', 1)
            ->assertJsonPath('page_id', $page->id)
            ->assertJsonPath('revision', 2)
            ->assertJsonPath('blocks.0.id', $id)
            ->assertJsonPath('blocks.0.data.content', "A\nB");
    }

    public function test_stale_revision_is_rejected_without_changes(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $url = "/pages/{$page->id}/blocks/bulk";

        $this->actingAs($owner)->postJson(
            $url,
            $this->payload(0, [$this->textBlock('Before')])
        )->assertOk()->assertJsonPath('revision', 1);

        $before = $this->snapshot($page);

        $this->postJson(
            $url,
            $this->payload(0, [$this->textBlock('After')])
        )->assertStatus(409)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'REVISION_CONFLICT')
            ->assertJsonPath('current_revision', 1);

        $this->assertSame($before, $this->snapshot($page));
    }

    public function test_empty_save_deletes_blocks_and_increases_revision(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $url = "/pages/{$page->id}/blocks/bulk";

        $this->actingAs($owner)->postJson(
            $url,
            $this->payload(0, [$this->textBlock('Before')])
        )->assertOk();

        $this->postJson(
            $url,
            $this->payload(1)
        )->assertOk()->assertExactJson([
            'success' => true,
            'revision' => 2,
            'blockIds' => [],
        ]);

        $this->assertSame(0, $page->blocks()->count());
        $this->assertSame(2, $page->fresh()->revision);
    }

    public function test_failed_save_rolls_back_blocks_and_revision(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $url = "/pages/{$page->id}/blocks/bulk";

        $first = $this->actingAs($owner)->postJson(
            $url,
            $this->payload(0, [$this->textBlock('Before')])
        )->assertOk();

        $before = $this->snapshot($page);

        $block = $this->textBlock('After');
        $block['id'] = $first->json('blockIds.0');

        $invalid = $this->textBlock('Invalid');
        $invalid['id'] = 999999;
        $invalid['sortOrder'] = 1;

        $this->postJson(
            $url,
            $this->payload(1, [$block, $invalid])
        )->assertNotFound();

        $this->assertSame($before, $this->snapshot($page));
    }

    public function test_invalid_save_metadata_is_rejected(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $this->actingAs($owner);

        $url = "/pages/{$page->id}/blocks/bulk";
        $before = $this->snapshot($page);

        $cases = [
            [['revision' => 0], 'schema_version'],
            [['schema_version' => 2, 'revision' => 0], 'schema_version'],
            [['schema_version' => 1], 'revision'],
            [['schema_version' => 1, 'revision' => -1], 'revision'],
            [['schema_version' => 1, 'revision' => 9007199254740992], 'revision'],
        ];

        foreach ($cases as [$metadata, $field]) {
            $this->postJson($url, array_merge($metadata, [
                'blocks' => [$this->textBlock('Invalid')],
            ]))
                ->assertUnprocessable()
                ->assertJsonValidationErrors($field);

            $this->assertSame($before, $this->snapshot($page));
        }
    }

    public function test_revision_limit_prevents_save(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $page->revision = 9007199254740991;
        $page->save();

        $before = $this->snapshot($page);

        $this->actingAs($owner)->postJson(
            "/pages/{$page->id}/blocks/bulk",
            $this->payload(
                9007199254740991,
                [$this->textBlock('Invalid')]
            )
        )->assertStatus(409)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'REVISION_LIMIT_REACHED')
            ->assertJsonPath('current_revision', 9007199254740991);

        $this->assertSame($before, $this->snapshot($page));
    }

    public function test_other_user_cannot_save_blocks(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $otherUser = User::factory()->create();
        $before = $this->snapshot($page);

        $this->actingAs($otherUser)->postJson(
            "/pages/{$page->id}/blocks/bulk",
            $this->payload(0, [$this->textBlock('Unauthorized')])
        )->assertForbidden();

        $this->assertSame($before, $this->snapshot($page));
    }
        public function test_save_metadata_requires_json_integers(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $this->actingAs($owner);

        $url = "/pages/{$page->id}/blocks/bulk";
        $before = $this->snapshot($page);

        $invalidValues = [
            '1',
            '0',
            ' 1 ',
            1.5,
            true,
            false,
            null,
            [],
            (object) [],
        ];

        foreach (['schema_version', 'revision'] as $field) {
            foreach ($invalidValues as $value) {
                $payload = $this->payload(0);
                $payload[$field] = $value;

                $this->postJson($url, $payload)
                    ->assertUnprocessable()
                    ->assertJsonPath('success', false)
                    ->assertJsonPath('code', 'VALIDATION_ERROR')
                    ->assertJsonValidationErrors($field);

                $this->assertSame(
                    $before,
                    $this->snapshot($page)
                );
            }
        }
    }

    public function test_unsupported_schema_has_specific_error_code(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $before = $this->snapshot($page);

        $this->actingAs($owner)->postJson(
            "/pages/{$page->id}/blocks/bulk",
            [
                'schema_version' => 2,
                'revision' => 0,
                'blocks' => [],
            ]
        )->assertUnprocessable()
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'SCHEMA_VERSION_UNSUPPORTED')
            ->assertJsonStructure([
                'success',
                'code',
                'message',
                'errors',
            ])
            ->assertJsonValidationErrors('schema_version');

        $this->assertSame($before, $this->snapshot($page));
    }
        public function test_invalid_json_requests_are_rejected(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $this->actingAs($owner);

        $url = "/pages/{$page->id}/blocks/bulk";
        $before = $this->snapshot($page);

        $cases = [
            ['{"schema_version":1.0,"revision":0,"blocks":[]}', 'schema_version'],
            ['{"schema_version":1,"revision":0.0,"blocks":[]}', 'revision'],
            ['{"schema_version":1,"revision":1e0,"blocks":[]}', 'revision'],
            ['{"schema_version":1,', 'request'],
            ['[]', 'request'],
            ['null', 'request'],
        ];

        foreach ($cases as [$content, $field]) {
            $this->call(
                'POST',
                $url,
                [],
                [],
                [],
                [
                    'CONTENT_TYPE' => 'application/json',
                    'HTTP_ACCEPT' => 'application/json',
                ],
                $content
            )->assertUnprocessable()
                ->assertJsonPath('success', false)
                ->assertJsonPath('code', 'VALIDATION_ERROR')
                ->assertJsonValidationErrors($field);

            $this->assertSame($before, $this->snapshot($page));
        }

        $this->post($url, $this->payload(0), [
            'Accept' => 'application/json',
        ])->assertUnprocessable()
            ->assertJsonPath('code', 'VALIDATION_ERROR')
            ->assertJsonValidationErrors('request');

        $this->assertSame($before, $this->snapshot($page));
    }
}
