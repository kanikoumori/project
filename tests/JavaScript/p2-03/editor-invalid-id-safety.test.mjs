import test from 'node:test';
import assert from 'node:assert/strict';

import { Editor } from '../../../resources/js/editor/editor.js';
import { AutoSaveManager } from '../../../resources/js/editor/services/AutoSaveManager.js';
import { BlockSerializer } from '../../../resources/js/editor/serializers/BlockSerializer.js';
import { HistoryManager } from '../../../resources/js/editor/managers/HistoryManager.js';

test('不正な既存IDを受信した場合は画面と履歴を保持して保存を停止する', async () => {
    const originalDocument = globalThis.document;
    const originalFetch = globalThis.fetch;
    const originalSerialize = BlockSerializer.prototype.serialize;

    const status = { textContent: '' };
    const saveButton = { disabled: false };

    const block = {
        dataset: {
            clientKey: 'block-a',
            blockId: '201'
        },
        textContent: '未保存の編集内容'
    };

    const canvas = {
        dataset: { pageId: '101' },
        querySelectorAll() {
            return [block];
        }
    };

    const editor = Object.create(Editor.prototype);

    editor.isPageLoaded = true;
    editor.revision = 5;
    editor.isSaving = false;
    editor.savePromise = null;
    editor.persistedBlockIds = new Set([201]);

    editor.autoSaveManager = new AutoSaveManager(editor);
    editor.autoSaveManager.interval = 60000;

    editor.historyManager = new HistoryManager();
    editor.historyManager.history = [
        [
            {
                id: 201,
                clientKey: 'block-a',
                data: { content: '保存前の内容' }
            }
        ],
        [
            {
                id: 201,
                clientKey: 'block-a',
                data: { content: block.textContent }
            }
        ]
    ];

    editor.historyManager.currentIndex = 1;

    const originalHistory = structuredClone(
        editor.historyManager.history
    );

    let calls = 0;

    try {
        globalThis.document = {
            getElementById(id) {
                if (id === 'save-status') return status;
                if (id === 'save-button') return saveButton;
                if (id === 'canvas') return canvas;
                return null;
            },
            querySelector() {
                return {
                    getAttribute() {
                        return 'test-csrf-token';
                    }
                };
            },
            querySelectorAll() {
                return [block];
            }
        };

        BlockSerializer.prototype.serialize = function () {
            return [{
                id: Number(block.dataset.blockId),
                clientKey: block.dataset.clientKey,
                type: 'text',
                sortOrder: 0,
                data: { content: block.textContent },
                settings: {
                    schemaVersion: 1,
                    desktop: {},
                    mobile: {}
                }
            }];
        };

        globalThis.fetch = async (url, options) => {
            calls++;

            assert.equal(url, '/pages/101/blocks/bulk');

            const request = JSON.parse(options.body);

            assert.equal(request.revision, 5);
            assert.equal(request.blocks[0].id, 201);
            assert.equal(
                request.blocks[0].data.content,
                '未保存の編集内容'
            );

            return new Response(JSON.stringify({
                success: true,
                revision: 6,
                blockIds: [999]
            }), {
                status: 200,
                headers: {
                    'Content-Type': 'application/json'
                }
            });
        };

        editor.autoSaveManager.markDirty();

        await assert.rejects(
            editor.save(),
            /レスポンス形式が不正/
        );

        assert.equal(editor.revision, 5);
        assert.equal(block.dataset.blockId, '201');
        assert.equal(block.textContent, '未保存の編集内容');

        assert.deepEqual(
            editor.historyManager.history,
            originalHistory
        );

        assert.equal(editor.historyManager.currentIndex, 1);
        assert.deepEqual([...editor.persistedBlockIds], [201]);

        assert.equal(editor.autoSaveManager.isDirty, true);
        assert.equal(editor.autoSaveManager.isPaused(), true);
        assert.equal(editor.autoSaveManager.timer, null);
        assert.equal(editor.isSaving, false);
        assert.equal(editor.savePromise, null);
        assert.equal(saveButton.disabled, true);

        assert.match(status.textContent, /保存に失敗/);

        editor.autoSaveManager.markDirty();

        await assert.rejects(
            editor.save(),
            /再保存を停止/
        );

        await editor.autoSaveManager.save();

        assert.equal(calls, 1);
        assert.equal(editor.autoSaveManager.timer, null);

    } finally {
        editor.autoSaveManager.cancelScheduledSave();

        globalThis.fetch = originalFetch;
        BlockSerializer.prototype.serialize = originalSerialize;

        if (originalDocument === undefined) {
            delete globalThis.document;
        } else {
            globalThis.document = originalDocument;
        }
    }
});
