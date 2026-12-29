<?php

namespace Tests\Feature;

use App\Models\Page;
use App\Models\PageHistory;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class LegacyBlockApiDisabledTest extends TestCase
{
    use RefreshDatabase;

    private function fixture(): array
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'INT107 site',
            'slug' => 'int107-site',
            'status' => 'draft',
        ]);

        $page = Page::create([
            'site_id' => $site->id,
            'title' => 'INT107 page',
            'slug' => 'int107-page',
            'sort_order' => 0,
            'is_home' => true,
            'status' => 'draft',
        ]);

        $block = $page->blocks()->create([
            'type' => 'text',
            'data' => ['content' => "Keep\nexisting"],
            'sort_order' => 0,
        ]);

        $history = PageHistory::create([
            'page_id' => $page->id,
            'version_number' => 1,
            'snapshot' => [
                'page' => $page->toArray(),
                'blocks' => [$block->toArray()],
            ],
        ]);

        return [$owner, $other, $page, $block, $history];
    }

    private function state(): array
    {
        $state = [];

        foreach ([
            'users',
            'sites',
            'pages',
            'blocks',
            'page_histories',
            'page_publications',
            'form_submissions',
        ] as $table) {
            $state[$table] = DB::table($table)
                ->orderBy('id')
                ->get()
                ->map(fn ($row) => (array) $row)
                ->all();
        }

        return $state;
    }

    public static function retiredEndpoints(): array
    {
        $endpoints = [];

        foreach ([
            ['POST', '/blocks', 404],
            ['PUT', '/blocks/{block}', 404],
            ['DELETE', '/blocks/{block}', 404],
            ['PUT', '/pages/{page}/blocks/reorder', 404],
            ['DELETE', '/pages/{page}/blocks', 405],
            ['POST', '/pages/{page}/autosave', 404],
            ['POST', '/histories/{history}/restore', 404],
        ] as [$method, $path, $status]) {
            foreach (['owner', 'other', 'guest'] as $actor) {
                $endpoints["{$method} {$path} {$actor}"] = [
                    $method, $path, $status, $actor,
                ];
            }
        }

        return $endpoints;
    }

    #[DataProvider('retiredEndpoints')]
    public function test_retired_api_cannot_change_data(
        string $method,
        string $path,
        int $status,
        string $actor
    ): void {
        [$owner, $other, $page, $block, $history] = $this->fixture();

        if ($actor !== 'guest') {
            $this->actingAs($actor === 'owner' ? $owner : $other);
        }

        $path = strtr($path, [
            '{page}' => (string) $page->id,
            '{block}' => (string) $block->id,
            '{history}' => (string) $history->id,
        ]);

        $before = $this->state();

        $this->json($method, $path, [
            'page_id' => $page->id,
            'revision' => 0,
            'type' => 'text',
            'data' => ['content' => 'Unexpected change'],
            'sort_order' => 7,
            'blocks' => [
                ['id' => $block->id, 'sort_order' => 9],
            ],
        ])->assertStatus($status);

        $this->assertSame($before, $this->state());
    }

    public function test_b01_b02_remain_available(): void
    {
        [$owner, , $page, $block] = $this->fixture();

        $historiesBefore = $this->state()['page_histories'];

        $this->actingAs($owner)
            ->getJson("/pages/{$page->id}/blocks")
            ->assertOk()
            ->assertJsonPath('revision', 0);

        $this->postJson("/pages/{$page->id}/blocks/bulk", [
            'schema_version' => 1,
            'revision' => 0,
            'blocks' => [[
                'id' => $block->id,
                'type' => 'text',
                'data' => ['content' => 'Updated by B-02'],
                'sortOrder' => 0,
            ]],
        ])
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('revision', 1)
            ->assertJsonPath('blockIds.0', $block->id);

        $this->assertSame(
            $historiesBefore,
            $this->state()['page_histories']
        );

        $this->assertSame(
            'Updated by B-02',
            $block->fresh()->data['content']
        );
    }

    public function test_existing_history_remains_readable(): void
    {
        [$owner, , $page, , $history] = $this->fixture();

        $before = $this->state();

        $this->actingAs($owner)
            ->getJson("/pages/{$page->id}/histories")
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonPath('0.id', $history->id)
            ->assertJsonPath('0.version_number', 1);

        $this->assertSame($before, $this->state());
    }

    public function test_other_user_cannot_read_history(): void
    {
        [, $other, $page] = $this->fixture();

        $before = $this->state();

        $this->actingAs($other)
            ->getJson("/pages/{$page->id}/histories")
            ->assertForbidden();

        $this->assertSame($before, $this->state());
    }
}
