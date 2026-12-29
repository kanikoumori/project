<?php

namespace App\Http\Controllers;
use Illuminate\Validation\ValidationException;
use App\Models\Block;
use App\Models\Page;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class BlockController extends Controller
{
    /**
     * ブロック一覧取得
     */
    public function index(Page $page)
    {
        $this->authorize('view', $page);

        return DB::transaction(function () use ($page) {
            $lockedPage = Page::query()
                ->sharedLock()
                ->findOrFail($page->getKey());

            $this->authorize('view', $lockedPage);

            $blocks = $lockedPage->blocks()
                ->orderBy('sort_order')
                ->orderBy('id')
                ->get()
                ->map(function (Block $block) {
                    $result = $block->toArray();

                    foreach (['data', 'settings'] as $field) {
                        $raw = $block->getRawOriginal($field);

                        $result[$field] = $raw === null
                            ? null
                            : json_decode(
                                $raw,
                                false,
                                512,
                                JSON_THROW_ON_ERROR
                            );
                    }

                    return $result;
                });
            return response()->json([
                'schema_version' => 1,
                'page_id' => $lockedPage->id,
                'revision' => $lockedPage->revision,
                'blocks' => $blocks,
            ]);
        });
    }
    /**
     * Revision-aware block save (B-02).
     */
    public function bulkSave(Request $request, Page $page)
    {
        $this->authorize('update', $page);

        // JSONの元の値を使用して厳密な型検証を行う
        $rawPayload = json_decode($request->getContent());

        if (!$request->isJson() || !is_object($rawPayload)) {
            throw ValidationException::withMessages([
                'request' => 'JSONオブジェクトを指定してください。',
            ]);
        }

        $errors = [];

        if (!is_int($rawPayload->schema_version ?? null)) {
            $errors['schema_version'] =
                'schema_versionは整数で指定してください。';
        }

        if (!is_int($rawPayload->revision ?? null)) {
            $errors['revision'] =
                'revisionは整数で指定してください。';
        }

        if (!is_array($rawPayload->blocks ?? null)) {
            $errors['blocks'] = 'blocks must be a JSON array.';
        } elseif (count($rawPayload->blocks) > 200) {
            $errors['blocks'] = 'A page may contain at most 200 blocks.';
        } else {
            foreach ($rawPayload->blocks as $index => $block) {
                $path = "blocks.{$index}";

                if (!is_object($block)) {
                    $errors[$path] = 'Each block must be a JSON object.';
                    continue;
                }

                if (
                    property_exists($block, 'id')
                    && (
                        !is_int($block->id)
                        || $block->id < 1
                        || $block->id > 9007199254740991
                    )
                ) {
                    $errors["{$path}.id"] =
                        'id must be a positive safe JSON integer.';
                }

                if (
                    property_exists($block, 'clientKey')
                    && !is_string($block->clientKey)
                ) {
                    $errors["{$path}.clientKey"] =
                        'clientKey must be a string.';
                }

                if (
                    property_exists($block, 'parentClientKey')
                    && $block->parentClientKey !== null
                    && !is_string($block->parentClientKey)
                ) {
                    $errors["{$path}.parentClientKey"] =
                        'parentClientKey must be a string or null.';
                }

                if (!is_string($block->type ?? null)) {
                    $errors["{$path}.type"] = 'type must be a string.';
                }

                if (
                    !is_int($block->sortOrder ?? null)
                    || $block->sortOrder < -2147483648
                    || $block->sortOrder > 2147483647
                ) {
                    $errors["{$path}.sortOrder"] =
                        'sortOrder must be a signed 32-bit JSON integer.';
                }

                if (
                    !is_object($block->data ?? null)
                    && !is_array($block->data ?? null)
                ) {
                    $errors["{$path}.data"] =
                        'data must be a JSON object or array.';
                }

                if (
                    property_exists($block, 'settings')
                    && !is_object($block->settings)
                    && !is_array($block->settings)
                ) {
                    $errors["{$path}.settings"] =
                        'settings must be a JSON object or array.';
                }
            }
        }

        if (
            is_int($rawPayload->schema_version ?? null)
            && $rawPayload->schema_version !== 1
        ) {
            $errors['schema_version'] =
                'Unsupported schema version.';
        }

        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        $validated = \Illuminate\Support\Facades\Validator::make(
            $request->json()->all(),
            [
            'schema_version' => ['required', 'integer', 'in:1'],
            'revision' => ['required', 'integer', 'min:0', 'max:9007199254740991'],

            'blocks' => ['present', 'array', 'max:200'],
            'blocks.*.id' => ['sometimes', 'required', 'integer', 'min:1', 'max:9007199254740991', 'distinct'],
            'blocks.*.clientKey' => ['sometimes', 'required', 'string', 'distinct'],
            'blocks.*.parentClientKey' => ['sometimes', 'nullable', 'string'],
            'blocks.*.type' => ['required', 'string', 'max:50'],
            'blocks.*.data' => ['present', 'array'],
            'blocks.*.settings' => ['sometimes', 'array'],
            'blocks.*.sortOrder' => ['required', 'integer', 'min:-2147483648', 'max:2147483647'],
            ]
        )->validate();

        $blocks = $validated['blocks'];

        foreach ($blocks as $index => &$blockData) {
            $rawBlock = (array) (
                ((array) ($rawPayload->blocks ?? []))[$index] ?? []
            );

            foreach (['data', 'settings'] as $field) {
                if (array_key_exists($field, $blockData)) {
                    $blockData[$field] = $this->restoreJsonShape(
                        $rawBlock[$field] ?? null,
                        $blockData[$field]
                    );
                }
            }
        }

        unset($blockData);

        // clientKeyから保存データの位置を特定できるようにする
        $indicesByKey = [];

        foreach ($blocks as $index => $blockData) {
            if (isset($blockData['clientKey'])) {
                $indicesByKey[$blockData['clientKey']] = $index;
            }
        }

        // 親コンテナの存在・種類・循環参照を事前に検証
        foreach ($blocks as $index => $blockData) {
            $parentKey = $blockData['parentClientKey'] ?? null;
            $visited = [];
            $containerDepth = $blockData['type'] === 'container' ? 1 : 0;

            while ($parentKey !== null) {
                if (isset($visited[$parentKey])) {
                    throw ValidationException::withMessages([
                        "blocks.{$index}.parentClientKey"
                            => 'コンテナの親子関係が循環しています。',
                    ]);
                }

                $visited[$parentKey] = true;

                if (!isset($indicesByKey[$parentKey])) {
                    throw ValidationException::withMessages([
                        "blocks.{$index}.parentClientKey"
                            => '親コンテナが保存対象に存在しません。',
                    ]);
                }

                $parentIndex = $indicesByKey[$parentKey];
                $parentData = $blocks[$parentIndex];

                if ($parentData['type'] !== 'container') {
                    throw ValidationException::withMessages([
                        "blocks.{$index}.parentClientKey"
                            => '親にはコンテナを指定してください。',
                    ]);
                }

                $containerDepth++;
                $parentKey = $parentData['parentClientKey'] ?? null;
            }

            if ($containerDepth > 5) {
                throw ValidationException::withMessages([
                    "blocks.{$index}.parentClientKey"
                        => 'Container nesting may not exceed five levels.',
                ]);
            }
        }

        return DB::transaction(function () use ($blocks, $page, $validated) {
            $page = Page::query()
                ->lockForUpdate()
                ->findOrFail($page->getKey());

            $this->authorize('update', $page);

            if ($page->revision !== (int) $validated['revision']) {
                return response()->json([
                    'success' => false,
                    'code' => 'REVISION_CONFLICT',
                    'message' => 'ページが既に更新されています。',
                    'current_revision' => $page->revision,
                ], 409);
            }

            if ($page->revision >= 9007199254740991) {
                return response()->json([
                    'success' => false,
                    'code' => 'REVISION_LIMIT_REACHED',
                    'message' => 'revisionが上限に達しています。',
                    'current_revision' => $page->revision,
                ], 409);
            }

            $savedIds = [];
            $idsByClientKey = [];

            // 第1段階：IDを確定する
            foreach ($blocks as $blockData) {
                $attributes = [
                    'type' => $blockData['type'],
                    'data' => $blockData['data'],
                    'sort_order' => $blockData['sortOrder'],

                    // 親子関係は第2段階で設定
                    'parent_id' => null,
                ];

                if (array_key_exists('settings', $blockData)) {
                    $attributes['settings'] = $blockData['settings'];
                }

                if (isset($blockData['id'])) {
                    // 別ページのブロックIDは更新できない
                    $block = $page->blocks()
                        ->findOrFail($blockData['id']);

                    $block->fill($attributes);

                    // arrayキャストで検知できないJSON構造変更を補完する
                    $rawJsonUpdates = [];

                    foreach (['data', 'settings'] as $field) {
                        if (!array_key_exists($field, $attributes)) {
                            continue;
                        }

                        $rawBefore = $block->getRawOriginal($field);
                        $rawAfter = $block->getAttributes()[$field];

                        if ($rawBefore !== $rawAfter && !$block->isDirty($field)) {
                            $rawJsonUpdates[$field] = $rawAfter;
                        }
                    }

                    $block->save();

                    if ($rawJsonUpdates !== []) {
                        $rawJsonUpdates['updated_at'] = now();

                        DB::table('blocks')
                            ->where('page_id', $page->id)
                            ->where('id', $block->id)
                            ->update($rawJsonUpdates);
                    }
                } else {
                    $block = $page->blocks()->create($attributes);
                }

                $savedIds[] = $block->id;

                if (isset($blockData['clientKey'])) {
                    $idsByClientKey[$blockData['clientKey']] = $block->id;
                }
            }

            // 第2段階：確定したIDで親子関係を設定
            foreach ($blocks as $index => $blockData) {
                $parentKey = $blockData['parentClientKey'] ?? null;

                if ($parentKey === null) {
                    continue;
                }

                $page->blocks()
                    ->whereKey($savedIds[$index])
                    ->update([
                        'parent_id' => $idsByClientKey[$parentKey],
                    ]);
            }

            // 保存対象から外れたブロックのみ削除
            $page->blocks()
                ->whereNotIn('id', $savedIds)
                ->delete();

            // 保存成功時にrevisionを更新
            $page->revision++;
            $page->save();

            return response()->json([
                'success' => true,
                'revision' => $page->revision,
                'blockIds' => $savedIds,
            ]);
        });
    }

    private function restoreJsonShape(
        mixed $raw,
        mixed $normalized
    ): mixed {
        if (is_object($raw) && is_array($normalized)) {
            $result = new \stdClass();

            foreach ($normalized as $key => $value) {
                $result->{(string) $key} = $this->restoreJsonShape(
                    $raw->{(string) $key} ?? null,
                    $value
                );
            }

            return $result;
        }

        if (is_array($raw) && is_array($normalized)) {
            foreach ($normalized as $key => $value) {
                $normalized[$key] = $this->restoreJsonShape(
                    $raw[$key] ?? null,
                    $value
                );
            }
        }

        return $normalized;
    }
}
