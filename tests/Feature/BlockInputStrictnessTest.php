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

class BlockInputStrictnessTest extends TestCase
{
    use RefreshDatabase;

    private function fixture(): array
    {
        $owner = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'Strict input site',
            'slug' => 'strict-input-site',
            'status' => 'draft',
        ]);

        $page = Page::create([
            'site_id' => $site->id,
            'title' => 'Strict input page',
            'slug' => 'strict-input-page',
            'sort_order' => 0,
            'is_home' => true,
            'status' => 'draft',
        ]);

        $block = $page->blocks()->create([
            'type' => 'text',
            'data' => ['content' => "Preserve\nexisting"],
            'sort_order' => 0,
        ]);

        PageHistory::create([
            'page_id' => $page->id,
            'version_number' => 1,
            'snapshot' => ['marker' => 'preserve'],
        ]);

        return [$owner, $page, $block];
    }

    private function state(): array
    {
        $state = [];

        foreach ([
            'sites',
            'pages',
            'blocks',
            'page_histories',
            'page_publications',
        ] as $table) {
            $state[$table] = DB::table($table)
                ->orderBy('id')
                ->get()
                ->map(fn ($row) => (array) $row)
                ->all();
        }

        return $state;
    }

    private function payload(array $blocks): array
    {
        return [
            'schema_version' => 1,
            'revision' => 0,
            'blocks' => $blocks,
        ];
    }

    private function block(array $extra = []): array
    {
        return array_replace([
            'type' => 'text',
            'data' => ['content' => 'Test content'],
            'sortOrder' => 0,
        ], $extra);
    }

    private function sendRaw(Page $page, array $payload)
    {
        return $this->call(
            'POST',
            "/pages/{$page->id}/blocks/bulk",
            [],
            [],
            [],
            [
                'CONTENT_TYPE' => 'application/json',
                'HTTP_ACCEPT' => 'application/json',
            ],
            json_encode(
                $payload,
                JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION
            )
        );
    }

    public static function invalidTypes(): array
    {
        return [
            'missing blocks' => ['root', 'blocks', null, true],
            'null blocks' => ['root', 'blocks', null],
            'object blocks' => ['root', 'blocks', (object) []],
            'string blocks' => ['root', 'blocks', 'invalid'],
            'boolean blocks' => ['root', 'blocks', false],

            'array block' => ['entry', '', []],
            'null block' => ['entry', '', null],
            'string block' => ['entry', '', 'invalid'],

            'missing data' => ['block', 'data', null, true],
            'null data' => ['block', 'data', null],
            'string data' => ['block', 'data', 'invalid'],
            'boolean data' => ['block', 'data', false],
            'numeric data' => ['block', 'data', 1],

            'null settings' => ['block', 'settings', null],
            'string settings' => ['block', 'settings', 'invalid'],
            'boolean settings' => ['block', 'settings', false],
            'numeric settings' => ['block', 'settings', 1],

            'string id' => ['block', 'id', '1'],
            'float id' => ['block', 'id', 1.0],
            'zero id' => ['block', 'id', 0],
            'negative id' => ['block', 'id', -1],
            'overflow id' => ['block', 'id', 9007199254740992],
            'boolean id' => ['block', 'id', true],

            'missing sortOrder' => ['block', 'sortOrder', null, true],
            'string sortOrder' => ['block', 'sortOrder', '0'],
            'float sortOrder' => ['block', 'sortOrder', 0.0],
            'null sortOrder' => ['block', 'sortOrder', null],
            'boolean sortOrder' => ['block', 'sortOrder', false],
            'underflow sortOrder' => ['block', 'sortOrder', -2147483649],
            'overflow sortOrder' => ['block', 'sortOrder', 2147483648],

            'numeric type' => ['block', 'type', 1],
            'boolean type' => ['block', 'type', true],
            'null type' => ['block', 'type', null],
            'long type' => ['block', 'type', str_repeat('a', 51)],

            'numeric clientKey' => ['block', 'clientKey', 1],
            'boolean clientKey' => ['block', 'clientKey', false],
            'null clientKey' => ['block', 'clientKey', null],

            'numeric parentClientKey' => ['block', 'parentClientKey', 1],
            'boolean parentClientKey' => ['block', 'parentClientKey', false],
            'array parentClientKey' => ['block', 'parentClientKey', []],
        ];
    }

    #[DataProvider('invalidTypes')]
    public function test_invalid_json_types_do_not_change_data(
        string $scope,
        string $field,
        mixed $value,
        bool $remove = false
    ): void {
        [$owner, $page, $block] = $this->fixture();

        $payload = $this->payload([
            $this->block(['id' => $block->id]),
        ]);

        if ($scope === 'root') {
            if ($remove) {
                unset($payload[$field]);
            } else {
                $payload[$field] = $value;
            }
        } elseif ($scope === 'entry') {
            $payload['blocks'][0] = $value;
        } else {
            if ($remove) {
                unset($payload['blocks'][0][$field]);
            } else {
                $payload['blocks'][0][$field] = $value;
            }
        }

        $before = $this->state();

        $this->actingAs($owner);

        $this->sendRaw($page, $payload)
            ->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonPath('code', 'VALIDATION_ERROR');

        $this->assertSame($before, $this->state());
    }

    public function test_query_string_cannot_replace_missing_blocks(): void
    {
        [$owner, $page] = $this->fixture();

        $before = $this->state();

        $query = http_build_query([
            'blocks' => [$this->block()],
        ]);

        $this->actingAs($owner)
            ->postJson("/pages/{$page->id}/blocks/bulk?{$query}", [
                'schema_version' => 1,
                'revision' => 0,
            ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_ERROR');

        $this->assertSame($before, $this->state());
    }

    public function test_two_hundred_blocks_are_allowed(): void
    {
        [$owner, $page] = $this->fixture();

        $blocks = [];

        for ($i = 0; $i < 200; $i++) {
            $blocks[] = $this->block(['sortOrder' => $i]);
        }

        $this->actingAs($owner);

        $this->sendRaw($page, $this->payload($blocks))
            ->assertOk()
            ->assertJsonCount(200, 'blockIds')
            ->assertJsonPath('revision', 1);

        $this->assertSame(200, $page->blocks()->count());
    }

    public function test_two_hundred_one_blocks_are_rejected(): void
    {
        [$owner, $page] = $this->fixture();

        $blocks = array_fill(0, 201, $this->block());
        $before = $this->state();

        $this->actingAs($owner);

        $this->sendRaw($page, $this->payload($blocks))
            ->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_ERROR');

        $this->assertSame($before, $this->state());
    }

    private function nestedContainers(int $depth): array
    {
        $blocks = [];

        for ($i = 1; $i <= $depth; $i++) {
            $blocks[] = [
                'type' => 'container',
                'clientKey' => "c{$i}",
                'parentClientKey' => $i === 1 ? null : 'c' . ($i - 1),
                'data' => (object) [],
                'sortOrder' => 0,
            ];
        }

        $blocks[] = $this->block([
            'clientKey' => 'leaf',
            'parentClientKey' => "c{$depth}",
        ]);

        return $blocks;
    }

    public function test_five_container_levels_are_allowed(): void
    {
        [$owner, $page] = $this->fixture();

        $this->actingAs($owner);

        $this->sendRaw(
            $page,
            $this->payload($this->nestedContainers(5))
        )
            ->assertOk()
            ->assertJsonCount(6, 'blockIds')
            ->assertJsonPath('revision', 1);

        $this->assertSame(6, $page->blocks()->count());
    }

    public function test_six_container_levels_are_rejected(): void
    {
        [$owner, $page] = $this->fixture();

        $before = $this->state();

        $this->actingAs($owner);

        $this->sendRaw(
            $page,
            $this->payload($this->nestedContainers(6))
        )
            ->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_ERROR');

        $this->assertSame($before, $this->state());
    }

    public function test_sort_order_integer_boundaries_are_allowed(): void
    {
        [$owner, $page] = $this->fixture();

        $this->actingAs($owner);

        $this->sendRaw($page, $this->payload([
            $this->block(['sortOrder' => -2147483648]),
            $this->block(['sortOrder' => 2147483647]),
        ]))
            ->assertOk()
            ->assertJsonPath('revision', 1);

        $this->assertSame(
            [-2147483648, 2147483647],
            $page->blocks()
                ->orderBy('sort_order')
                ->pluck('sort_order')
                ->map(fn ($value) => (int) $value)
                ->all()
        );
    }

    public function test_maximum_type_length_is_allowed(): void
    {
        [$owner, $page] = $this->fixture();

        $type = str_repeat('a', 50);

        $this->actingAs($owner);

        $this->sendRaw(
            $page,
            $this->payload([$this->block(['type' => $type])])
        )->assertOk();

        $this->assertSame(
            $type,
            $page->blocks()->firstOrFail()->type
        );
    }
}
