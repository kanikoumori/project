<?php

namespace Tests\Feature;

use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Tests\TestCase;

class BlockTransactionFailureTest extends TestCase
{
    use RefreshDatabase;

    private function snapshot(Page $page): array
    {
        return [
            'page' => $page->fresh()->getAttributes(),
            'blocks' => $page->blocks()
                ->orderBy('id')
                ->get()
                ->map(fn ($block) => $block->getAttributes())
                ->all(),
            'history_count' => DB::table('page_histories')->count(),
        ];
    }

    public function test_internal_failure_rolls_back_all_save_changes(): void
    {
        $owner = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'Transaction Test Site',
            'slug' => 'transaction-test-site',
            'status' => 'draft',
        ]);

        $page = Page::create([
            'site_id' => $site->id,
            'title' => 'Transaction Test',
            'slug' => 'transaction-test',
            'sort_order' => 0,
            'is_home' => true,
            'status' => 'draft',
        ]);

        $url = "/pages/{$page->id}/blocks/bulk";

        $first = $this->actingAs($owner)->postJson($url, [
            'schema_version' => 1,
            'revision' => 0,
            'blocks' => [
                [
                    'type' => 'text',
                    'data' => ['content' => 'Before A'],
                    'sortOrder' => 0,
                ],
                [
                    'type' => 'text',
                    'data' => ['content' => 'Before B'],
                    'sortOrder' => 1,
                ],
            ],
        ])->assertOk()
          ->assertJsonPath('revision', 1);

        $idA = $first->json('blockIds.0');
        $idB = $first->json('blockIds.1');

        $before = $this->snapshot($page);

        $injected = false;
        $during = null;

        Page::updated(function (Page $updated) use (
            $page,
            &$injected,
            &$during
        ) {
            if (
                $updated->id !== $page->id ||
                !$updated->wasChanged('revision') ||
                $updated->revision !== 2
            ) {
                return;
            }

            $during = $this->snapshot($updated);
            $injected = true;

            throw new RuntimeException(
                'PG_TX_01_PRIVATE_FAILURE_MARKER'
            );
        });

        $response = $this->postJson($url, [
            'schema_version' => 1,
            'revision' => 1,
            'blocks' => [
                [
                    'id' => $idA,
                    'type' => 'text',
                    'data' => ['content' => 'After A'],
                    'sortOrder' => 0,
                ],
                [
                    'type' => 'text',
                    'data' => ['content' => 'New C'],
                    'sortOrder' => 1,
                ],
            ],
        ]);

        $response->assertStatus(500)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'INTERNAL_SERVER_ERROR')
            ->assertDontSee('PG_TX_01_PRIVATE_FAILURE_MARKER');

        $this->assertTrue($injected);
        $this->assertNotNull($during);

        $this->assertEquals(2, $during['page']['revision']);
        $this->assertCount(2, $during['blocks']);

        $duringIds = array_column($during['blocks'], 'id');

        $this->assertContains($idA, $duringIds);
        $this->assertNotContains($idB, $duringIds);

        $contents = array_map(
            fn ($block) => json_decode(
                $block['data'],
                true
            )['content'],
            $during['blocks']
        );

        $this->assertSame(['After A', 'New C'], $contents);

        $this->assertSame($before, $this->snapshot($page));
        $this->assertSame(1, $page->fresh()->revision);

        $this->getJson("/pages/{$page->id}/blocks")
            ->assertOk()
            ->assertJsonPath('revision', 1)
            ->assertJsonPath('blocks.0.id', $idA)
            ->assertJsonPath('blocks.0.data.content', 'Before A')
            ->assertJsonPath('blocks.1.id', $idB)
            ->assertJsonPath('blocks.1.data.content', 'Before B');
    }
}
