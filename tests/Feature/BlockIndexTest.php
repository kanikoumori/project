<?php

namespace Tests\Feature;

use App\Models\Block;
use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class BlockIndexTest extends TestCase
{
    use RefreshDatabase;

    private function createPage(User $owner): Page
    {
        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'テストサイト',
            'slug' => 'test-site',
            'status' => 'draft',
        ]);

        return Page::create([
            'site_id' => $site->id,
            'title' => 'テストページ',
            'slug' => 'test-page',
            'sort_order' => 0,
            'is_home' => true,
            'status' => 'draft',
        ]);
    }

    // B01-T01・T02・T03
    public function test_index_returns_empty_blocks_with_revision(): void
    {
        $owner = User::factory()->create();
        $page = $this->createPage($owner);

        $page->revision = 5;
        $page->save();

        $this->actingAs($owner)
            ->getJson("/pages/{$page->id}/blocks")
            ->assertOk()
            ->assertExactJson([
                'schema_version' => 1,
                'page_id' => $page->id,
                'revision' => 5,
                'blocks' => [],
            ]);
    }

    // B01-T04
    public function test_index_returns_blocks_in_stable_order(): void
    {
        $owner = User::factory()->create();
        $page = $this->createPage($owner);

        $blocks = [];

        foreach ([2, 0, 0, 1] as $order) {
            $blocks[] = Block::create([
                'page_id' => $page->id,
                'type' => 'text',
                'data' => ['content' => 'テスト'],
                'sort_order' => $order,
            ]);
        }

        $response = $this->actingAs($owner)
            ->getJson("/pages/{$page->id}/blocks")
            ->assertOk();

        $this->assertSame(
            [
                $blocks[1]->id,
                $blocks[2]->id,
                $blocks[3]->id,
                $blocks[0]->id,
            ],
            array_column($response->json('blocks'), 'id')
        );
    }

    // B01-T05
    public function test_index_preserves_block_hierarchy(): void
    {
        $owner = User::factory()->create();
        $page = $this->createPage($owner);

        $parent = Block::create([
            'page_id' => $page->id,
            'type' => 'container',
            'data' => [],
            'sort_order' => 0,
        ]);

        $child = Block::create([
            'page_id' => $page->id,
            'parent_id' => $parent->id,
            'type' => 'text',
            'data' => ['content' => "A\n\nB"],
            'sort_order' => 0,
        ]);

        $response = $this->actingAs($owner)
            ->getJson("/pages/{$page->id}/blocks")
            ->assertOk();

        $response->assertJsonCount(2, 'blocks');

        $blocks = collect($response->json('blocks'));

        $savedParent = $blocks->firstWhere('id', $parent->id);
        $savedChild = $blocks->firstWhere('id', $child->id);

        $this->assertNotNull($savedParent);
        $this->assertNotNull($savedChild);
        $this->assertNull($savedParent['parent_id']);
        $this->assertSame($parent->id, $savedChild['parent_id']);
        $this->assertSame("A\n\nB", $savedChild['data']['content']);
    }

    // B01-T06
    public function test_other_user_cannot_get_blocks(): void
    {
        $owner = User::factory()->create();
        $otherUser = User::factory()->create();
        $page = $this->createPage($owner);

        $this->actingAs($otherUser)
            ->getJson("/pages/{$page->id}/blocks")
            ->assertForbidden();
    }

    // B01-T07
    public function test_guest_cannot_get_blocks(): void
    {
        $owner = User::factory()->create();
        $page = $this->createPage($owner);

        $this->getJson("/pages/{$page->id}/blocks")
            ->assertUnauthorized();
    }

    // B01-T08
    public function test_index_returns_not_found_for_missing_page(): void
    {
        $owner = User::factory()->create();

        $this->actingAs($owner)
            ->getJson('/pages/999999/blocks')
            ->assertNotFound();
    }

    // B01-T09
    public function test_index_does_not_modify_page_or_blocks(): void
    {
        $owner = User::factory()->create();
        $page = $this->createPage($owner);

        $page->revision = 7;
        $page->save();

        Block::create([
            'page_id' => $page->id,
            'type' => 'text',
            'data' => ['content' => '変更しない'],
            'sort_order' => 0,
        ]);

        $beforePage = $page->fresh()->getAttributes();

        $beforeBlocks = $page->blocks()
            ->orderBy('id')
            ->get()
            ->map(fn ($block) => $block->getAttributes())
            ->all();

        $this->actingAs($owner)
            ->getJson("/pages/{$page->id}/blocks")
            ->assertOk()
            ->assertJsonPath('revision', 7);

        $this->assertSame(
            $beforePage,
            $page->fresh()->getAttributes()
        );

        $this->assertSame(
            $beforeBlocks,
            $page->blocks()
                ->orderBy('id')
                ->get()
                ->map(fn ($block) => $block->getAttributes())
                ->all()
        );
    }
}
