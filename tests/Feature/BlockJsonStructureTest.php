<?php

namespace Tests\Feature;

use App\Models\Block;
use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class BlockJsonStructureTest extends TestCase
{
    use RefreshDatabase;

    private function createOwnedPage(): array
    {
        $owner = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'JSON Structure Test',
            'slug' => 'json-structure-test',
            'status' => 'draft',
        ]);

        $page = Page::create([
            'site_id' => $site->id,
            'title' => 'JSON Test Page',
            'slug' => 'json-test-page',
            'sort_order' => 0,
            'is_home' => true,
            'status' => 'draft',
        ]);

        return [$owner, $page];
    }

    private function saveBlock(
        Page $page,
        mixed $data,
        array $extra = []
    ): int {
        $response = $this->postJson(
            "/pages/{$page->id}/blocks/bulk",
            [
                'schema_version' => 1,
                'revision' => $page->fresh()->revision,
                'blocks' => [
                    array_merge([
                        'type' => 'container',
                        'data' => $data,
                        'sortOrder' => 0,
                    ], $extra),
                ],
            ]
        );

        $response->assertOk()
            ->assertJsonPath('success', true);

        return $response->json('blockIds.0');
    }

    private function assertJsonShape(
        mixed $expected,
        mixed $actual
    ): void {
        if (is_object($expected)) {
            $this->assertInstanceOf(\stdClass::class, $actual);

            $expectedProperties = get_object_vars($expected);
            $actualProperties = get_object_vars($actual);

            $this->assertCount(
                count($expectedProperties),
                $actualProperties
            );

            foreach ($expectedProperties as $key => $value) {
                $this->assertTrue(
                    array_key_exists($key, $actualProperties)
                );

                $this->assertJsonShape(
                    $value,
                    $actualProperties[$key]
                );
            }

            return;
        }

        if (is_array($expected)) {
            $this->assertIsArray($actual);
            $this->assertSame(
                array_keys($expected),
                array_keys($actual)
            );

            foreach ($expected as $key => $value) {
                $this->assertJsonShape($value, $actual[$key]);
            }

            return;
        }

        $this->assertSame($expected, $actual);
    }

    private function assertStoredAndReturned(
        Page $page,
        int $blockId,
        string $field,
        mixed $expected
    ): void {
        $block = Block::findOrFail($blockId);
        $raw = $block->getRawOriginal($field);

        $stored = $raw === null
            ? null
            : json_decode($raw, false, 512, JSON_THROW_ON_ERROR);

        $this->assertJsonShape($expected, $stored);

        $response = $this->getJson(
            "/pages/{$page->id}/blocks"
        );

        $response->assertOk()
            ->assertJsonPath(
                'revision',
                $page->fresh()->revision
            );

        $payload = json_decode(
            $response->getContent(),
            false,
            512,
            JSON_THROW_ON_ERROR
        );

        $this->assertIsArray($payload->blocks);
        $this->assertCount(1, $payload->blocks);
        $this->assertSame($blockId, $payload->blocks[0]->id);
        $this->assertTrue(
            property_exists($payload->blocks[0], $field)
        );

        $this->assertJsonShape(
            $expected,
            $payload->blocks[0]->{$field}
        );
    }

    // J01: 空オブジェクト
    public function test_empty_object_is_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $this->actingAs($owner);

        $id = $this->saveBlock($page, (object) []);

        $this->assertStoredAndReturned(
            $page, $id, 'data', (object) []
        );
    }

    // J02: 空配列
    public function test_empty_array_is_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $this->actingAs($owner);

        $id = $this->saveBlock($page, []);

        $this->assertStoredAndReturned(
            $page, $id, 'data', []
        );
    }

    // J03: 入れ子のJSON構造
    public function test_nested_json_shapes_are_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $this->actingAs($owner);

        $data = (object) [
            'emptyObject' => (object) [],
            'emptyArray' => [],
            'nested' => [
                (object) [],
                [],
                (object) [
                    'items' => [],
                    'object' => (object) [],
                ],
            ],
            'numericKeys' => (object) [
                '0' => 'A',
                '1' => 'B',
            ],
        ];

        $id = $this->saveBlock($page, $data);

        $this->assertStoredAndReturned(
            $page, $id, 'data', $data
        );
    }

    // J04: desktop・mobile
    public function test_device_settings_objects_are_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $this->actingAs($owner);

        $settings = (object) [
            'schemaVersion' => 1,
            'desktop' => (object) [],
            'mobile' => (object) [],
        ];

        $id = $this->saveBlock($page, (object) [], [
            'settings' => $settings,
        ]);

        $this->assertStoredAndReturned(
            $page, $id, 'settings', $settings
        );
    }

    // J05: BUG-005および値の保持
    public function test_zero_false_and_text_values_are_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $this->actingAs($owner);

        $data = (object) [
            'items' => [
                '',
                ' A ',
                ' ',
                '　',
                "\nA\n\nB\n",
            ],
            'emptyItems' => [],
            'singleEmptyItem' => [''],
            'zero' => 0,
            'disabled' => false,
            'emptyString' => '',
        ];

        $id = $this->saveBlock($page, $data, [
            'type' => 'list',
        ]);

        $this->assertStoredAndReturned(
            $page, $id, 'data', $data
        );
    }

    // J06: settingsの正規化維持
    public function test_settings_normalization_is_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $this->actingAs($owner);

        $settings = (object) [
            'direction' => ' row ',
            'gap' => 0,
            'enabled' => false,
            'example' => '',
            'desktop' => (object) [],
            'mobile' => (object) [],
        ];

        $expected = (object) [
            'direction' => 'row',
            'gap' => 0,
            'enabled' => false,
            'example' => null,
            'desktop' => (object) [],
            'mobile' => (object) [],
        ];

        $id = $this->saveBlock($page, (object) [], [
            'settings' => $settings,
        ]);

        $this->assertStoredAndReturned(
            $page, $id, 'settings', $expected
        );
    }

    // J07: []から{}への更新
    public function test_array_can_be_updated_to_object(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $this->actingAs($owner);

        $id = $this->saveBlock($page, [], [
            'settings' => [],
        ]);

        $this->assertStoredAndReturned(
            $page, $id, 'data', []
        );

        $this->assertStoredAndReturned(
            $page, $id, 'settings', []
        );

        $updatedId = $this->saveBlock(
            $page,
            (object) [],
            [
                'id' => $id,
                'settings' => (object) [],
            ]
        );

        $this->assertSame($id, $updatedId);
        $this->assertSame(2, $page->fresh()->revision);

        $this->assertStoredAndReturned(
            $page, $id, 'data', (object) []
        );

        $this->assertStoredAndReturned(
            $page, $id, 'settings', (object) []
        );
    }

    // J08: {}から[]への更新
    public function test_object_can_be_updated_to_array(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $this->actingAs($owner);

        $id = $this->saveBlock($page, (object) [], [
            'settings' => (object) [],
        ]);

        $this->assertStoredAndReturned(
            $page, $id, 'data', (object) []
        );

        $this->assertStoredAndReturned(
            $page, $id, 'settings', (object) []
        );

        $updatedId = $this->saveBlock($page, [], [
            'id' => $id,
            'settings' => [],
        ]);

        $this->assertSame($id, $updatedId);
        $this->assertSame(2, $page->fresh()->revision);

        $this->assertStoredAndReturned(
            $page, $id, 'data', []
        );

        $this->assertStoredAndReturned(
            $page, $id, 'settings', []
        );
    }

    // J09: settings省略時の保持
    public function test_omitted_settings_are_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $this->actingAs($owner);

        $settings = (object) [
            'schemaVersion' => 1,
            'desktop' => (object) ['gap' => 0],
            'mobile' => (object) [],
        ];

        $id = $this->saveBlock($page, (object) [], [
            'settings' => $settings,
        ]);

        $before = Block::findOrFail($id)
            ->getRawOriginal('settings');

        $updatedId = $this->saveBlock(
            $page,
            (object) ['updated' => true],
            ['id' => $id]
        );

        $this->assertSame($id, $updatedId);

        $this->assertSame(
            $before,
            Block::findOrFail($id)->getRawOriginal('settings')
        );

        $this->assertStoredAndReturned(
            $page, $id, 'settings', $settings
        );
    }

    // J10: SQL NULLの保持
    public function test_sql_null_settings_are_preserved(): void
    {
        [$owner, $page] = $this->createOwnedPage();
        $this->actingAs($owner);

        $id = $this->saveBlock($page, (object) []);

        $this->assertNull(
            Block::findOrFail($id)->getRawOriginal('settings')
        );

        $this->assertStoredAndReturned(
            $page, $id, 'settings', null
        );
    }
}
