<?php

namespace Tests\Feature;

use App\Models\Block;
use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Tests\TestCase;

class BlockDataPreservationTest extends TestCase
{
    use RefreshDatabase;

    private function createOwnedPage(): array
    {
        $owner = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'BUG-005 Test Site',
            'slug' => 'bug005-test-site',
            'status' => 'draft',
        ]);

        $page = Page::create([
            'site_id' => $site->id,
            'title' => 'BUG-005 Test Page',
            'slug' => 'bug005-test-page',
            'sort_order' => 0,
            'is_home' => true,
            'status' => 'draft',
        ]);

        return [$owner, $page];
    }

    private function preservationItems(): array
    {
        return [
            ' A ',
            '',
            "\nA\n",
            "\n",
            ' ',
            "\u{3000}",
            "A\n\nB",
            null,
        ];
    }

    private function listBlock(
        array $items,
        int $sortOrder = 0
    ): array {
        return [
            'type' => 'list',
            'data' => ['items' => $items],
            'sortOrder' => $sortOrder,
        ];
    }

    private function assertSavedData(
        Page $page,
        int $blockId,
        array $expected
    ): void {
        $block = Block::findOrFail($blockId);

        $this->assertSame($page->id, $block->page_id);
        $this->assertSame($expected, $block->data);

        $response = $this->getJson(
            "/pages/{$page->id}/blocks"
        )->assertOk();

        $saved = collect($response->json('blocks'))
            ->firstWhere('id', $blockId);

        $this->assertNotNull($saved);
        $this->assertSame($expected, $saved['data']);
    }

    public function test_bulk_save_preserves_block_data(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $items = $this->preservationItems();

        $response = $this->actingAs($owner)
            ->postJson("/pages/{$page->id}/blocks/bulk", [
                'schema_version' => 1,
                'revision' => $page->fresh()->revision,
                'blocks' => [$this->listBlock($items)],
            ])
            ->assertOk();

        $this->assertSavedData(
            $page,
            $response->json('blockIds.0'),
            ['items' => $items]
        );
    }

    public function test_retired_single_save_cannot_change_block_data(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $items = $this->preservationItems();

        $response = $this->actingAs($owner)
            ->postJson("/pages/{$page->id}/blocks/bulk", [
                'schema_version' => 1,
                'revision' => $page->fresh()->revision,
                'blocks' => [$this->listBlock($items)],
            ])
            ->assertOk();

        $beforeRevision = $page->fresh()->revision;

        $this->postJson('/blocks', [
            'page_id' => $page->id,
            'type' => 'list',
            'data' => ['items' => ['unexpected']],
            'sort_order' => 0,
        ])->assertNotFound();

        $this->assertSame(1, $page->blocks()->count());
        $this->assertSame($beforeRevision, $page->fresh()->revision);

        $this->assertSavedData(
            $page,
            $response->json('blockIds.0'),
            ['items' => $items]
        );
    }

    public function test_empty_array_and_empty_string_are_distinct(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $response = $this->actingAs($owner)
            ->postJson("/pages/{$page->id}/blocks/bulk", [
                'schema_version' => 1,
                'revision' => $page->fresh()->revision,
                'blocks' => [
                    $this->listBlock([], 0),
                    $this->listBlock([''], 1),
                ],
            ])
            ->assertOk();

        $this->assertSame(2, $page->blocks()->count());

        $this->assertSavedData(
            $page,
            $response->json('blockIds.0'),
            ['items' => []]
        );

        $this->assertSavedData(
            $page,
            $response->json('blockIds.1'),
            ['items' => ['']]
        );
    }

    public function test_repeated_save_preserves_data_and_id(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $this->actingAs($owner);

        $items = $this->preservationItems();

        $blockId = null;

        for ($round = 0; $round < 3; $round++) {
            $payload = $this->listBlock($items);

            if ($blockId !== null) {
                $payload['id'] = $blockId;
            }

            $response = $this->postJson(
                "/pages/{$page->id}/blocks/bulk",
                [ 'schema_version' => 1, 'revision' => $page->fresh()->revision, 'blocks' => [$payload]]
            )->assertOk();

            $savedId = $response->json('blockIds.0');

            if ($blockId !== null) {
                $this->assertSame($blockId, $savedId);
            }

            $blockId = $savedId;

            $this->assertSame(1, $page->blocks()->count());

            $this->assertSavedData(
                $page,
                $blockId,
                ['items' => $items]
            );
        }
    }

    public function test_other_block_data_is_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $definitions = [
            [
                'type' => 'heading',
                'data' => [
                    'content' => "\n Heading \n",
                    'tag' => 'h1',
                ],
            ],
            [
                'type' => 'text',
                'data' => [
                    'content' => "Line 1\nLine 2",
                    'style' => ['height' => ''],
                ],
            ],
            [
                'type' => 'button',
                'data' => [
                    'label' => ' Button ',
                    'url' => '/',
                ],
            ],
            [
                'type' => 'table',
                'data' => [
                    'rows' => [
                        [
                            [
                                'text' => " Cell\n",
                                'textColor' => '',
                                'backgroundColor' => '',
                                'border' => '',
                                'colspan' => 1,
                                'rowspan' => 1,
                            ],
                        ],
                    ],
                    'mergedCells' => null,
                ],
            ],
        ];

        $blocks = [];

        foreach ($definitions as $index => $definition) {
            $blocks[] = [
                ...$definition,
                'sortOrder' => $index,
            ];
        }

        $response = $this->actingAs($owner)
            ->postJson("/pages/{$page->id}/blocks/bulk", [
                'schema_version' => 1,
                'revision' => $page->fresh()->revision,
                'blocks' => $blocks,
            ])
            ->assertOk();

        $this->assertSame(4, $page->blocks()->count());

        foreach ($definitions as $index => $definition) {
            $id = $response->json("blockIds.{$index}");

            $this->assertSame(
                $definition['type'],
                Block::findOrFail($id)->type
            );

            $this->assertSavedData(
                $page,
                $id,
                $definition['data']
            );
        }
    }

    public function test_metadata_normalization_is_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $this->actingAs($owner);

        $response = $this->postJson(
            "/pages/{$page->id}/blocks/bulk",
            [
                'schema_version' => 1,
                'revision' => $page->fresh()->revision,
                'blocks' => [
                    [
                        'type' => ' container ',
                        'clientKey' => ' parent ',
                        'parentClientKey' => '',
                        'data' => [],
                        'sortOrder' => 0,
                    ],
                    [
                        'type' => ' list ',
                        'clientKey' => ' child ',
                        'parentClientKey' => 'parent',
                        'data' => ['items' => [' A ']],
                        'sortOrder' => 1,
                    ],
                ],
            ]
        )->assertOk();

        $parent = Block::findOrFail(
            $response->json('blockIds.0')
        );

        $child = Block::findOrFail(
            $response->json('blockIds.1')
        );

        $this->assertSame('container', $parent->type);
        $this->assertNull($parent->parent_id);
        $this->assertSame('list', $child->type);
        $this->assertSame($parent->id, $child->parent_id);
        $this->assertSame(['items' => [' A ']], $child->data);

        foreach (['type', 'clientKey'] as $field) {
            $invalid = [
                'type' => 'list',
                'clientKey' => 'valid-key',
                'data' => ['items' => ['']],
                'sortOrder' => 0,
            ];

            $invalid[$field] = ' ';

            $this->postJson(
                "/pages/{$page->id}/blocks/bulk",
                [ 'schema_version' => 1, 'revision' => $page->fresh()->revision, 'blocks' => [$invalid]]
            )
                ->assertUnprocessable()
                ->assertJsonValidationErrors("blocks.0.{$field}");
        }

        $this->assertSame(2, $page->blocks()->count());
    }

    public function test_settings_normalization_is_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $response = $this->actingAs($owner)
            ->postJson("/pages/{$page->id}/blocks/bulk", [
                'schema_version' => 1,
                'revision' => $page->fresh()->revision,
                'blocks' => [
                    [
                        'type' => 'container',
                        'data' => [],
                        'settings' => [
                            'direction' => ' row ',
                            'gap' => 16,
                            'example' => '',
                        ],
                        'sortOrder' => 0,
                    ],
                ],
            ])
            ->assertOk();

        $block = Block::findOrFail(
            $response->json('blockIds.0')
        );

        $this->assertSame([
            'direction' => 'row',
            'gap' => 16,
            'example' => null,
        ], $block->settings);
    }

    public function test_other_user_cannot_modify_block_data(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $block = Block::create([
            'page_id' => $page->id,
            'type' => 'list',
            'data' => ['items' => [' Before ', '']],
            'sort_order' => 0,
        ]);

        $before = $block->fresh()->getAttributes();

        $otherUser = User::factory()->create();

        $this->actingAs($otherUser)
            ->postJson("/pages/{$page->id}/blocks/bulk", [
                'schema_version' => 1,
                'revision' => $page->fresh()->revision,
                'blocks' => [
                    $this->listBlock([' Unauthorized ']),
                ],
            ])
            ->assertForbidden();

        $this->assertSame(
            $before,
            $block->fresh()->getAttributes()
        );

        $this->assertSame(1, $page->blocks()->count());
    }

    public function test_invalid_bulk_save_keeps_existing_data(): void
    {
        [$owner, $page] = $this->createOwnedPage();

        $block = Block::create([
            'page_id' => $page->id,
            'type' => 'list',
            'data' => ['items' => [' Before ', '']],
            'sort_order' => 0,
        ]);

        $before = $block->fresh()->getAttributes();

        $this->actingAs($owner)
            ->postJson("/pages/{$page->id}/blocks/bulk", [
                'schema_version' => 1,
                'revision' => $page->fresh()->revision,
                'blocks' => [
                    [
                        'id' => $block->id,
                        'type' => 'list',
                        'data' => ['items' => [' After ']],
                        'sortOrder' => 0,
                    ],
                    [
                        'type' => '',
                        'data' => ['items' => ['']],
                        'sortOrder' => 1,
                    ],
                ],
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('blocks.1.type');

        $this->assertSame(
            $before,
            $block->fresh()->getAttributes()
        );

        $this->assertSame(1, $page->blocks()->count());
    }

    public function test_unrelated_request_keeps_normalization(): void
    {
        Route::post(
            '/__test/bug005-normalization',
            function (Request $request) {
                return response()->json($request->all());
            }
        );

        $this->postJson('/__test/bug005-normalization', [
            'data' => [
                'items' => $this->preservationItems(),
            ],
        ])
            ->assertOk()
            ->assertExactJson([
                'data' => [
                    'items' => [
                        'A',
                        null,
                        'A',
                        null,
                        null,
                        null,
                        "A\n\nB",
                        null,
                    ],
                ],
            ]);
    }
}
